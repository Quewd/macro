//! Brings a page back by itself when its renderer process dies (a crash, the
//! system reclaiming memory, the GPU or network service restarting under it)
//! or when it was left on Chromium's error page because the page's server or
//! the network was down. It reloads the last good page with a backoff until
//! the page loads again. The app's own pages only: browser tabs keep their
//! error pages.

mod policy;

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::plugin::{Builder, TauriPlugin};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Runtime, Webview};

#[derive(Default)]
struct Recoveries(Mutex<HashMap<String, policy::Recovery>>);

/// For callbacks that carry no handle: the CEF frame observer.
static APP: OnceLock<AppHandle<crate::AppRuntime>> = OnceLock::new();

/// Registers the state and the page-load watch. Pair with
/// [`renderer_terminated`] in the runtime's process-termination callback.
pub fn plugin() -> TauriPlugin<crate::AppRuntime> {
    Builder::new("renderer-recovery")
        .setup(|app, _| {
            app.manage(Recoveries::default());
            let _ = APP.set(app.clone());
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if !is_app_webview(webview.label()) {
                return;
            }
            // The bundled offline page is a stop on the way back, not a page
            // to return to: wait there and keep trying the page it names.
            if is_offline_page(payload.url()) {
                if payload.event() == PageLoadEvent::Started {
                    crate::hold_deep_links(webview.app_handle());
                } else {
                    if let Some(back) = page_to_return_to(payload.url()) {
                        with_recovery(webview.app_handle(), webview.label(), |recovery| {
                            recovery.return_to(&back)
                        });
                    }
                    schedule(webview, "page is offline");
                }
                return;
            }
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            let url = payload.url().to_string();
            if policy::is_error_page(&url) {
                schedule(webview, "page failed to load");
                return;
            }
            with_recovery(webview.app_handle(), webview.label(), |recovery| {
                recovery.loaded(&url, Instant::now())
            });
            let page = payload.url().clone();
            if is_hosted_page(&page) {
                // The live page's own document says whether it is the app: the
                // server's error page and Chromium's both finish under the
                // app's address.
                leave_if_error_page(webview, &page);
            } else if is_local_dev_page(&page) {
                // A dev page whose server is down finishes on Chromium's error
                // page under its own address; ask the server to tell the two
                // apart.
                let app = webview.app_handle().clone();
                let label = webview.label().to_owned();
                tauri::async_runtime::spawn(async move {
                    if !reachable(&page).await
                        && let Some(webview) = app_webview(&app, &label)
                    {
                        schedule(&webview, "page server unreachable");
                    }
                });
            }
        })
        .build()
}

/// The main frame of window `label` failed to navigate to `url` (server
/// down, no network). A cancelled navigation reports the same and leaves the
/// page that was there, so act only once the page is really gone. Show the
/// bundled offline page (which retries by itself when the network returns)
/// instead of Chromium's error page, then keep the backoff reload running.
/// Called from CEF's UI thread: returns at once and does the work on the
/// async runtime.
pub fn main_frame_failed(label: &str, url: &url::Url) {
    if !is_app_webview(label) || !matches!(url.scheme(), "http" | "https") || is_offline_page(url) {
        return;
    }
    let Some(app) = APP.get() else {
        return;
    };
    let app = app.clone();
    let label = label.to_owned();
    let url = url.clone();
    tauri::async_runtime::spawn(async move {
        let gone = if is_hosted_page(&url) {
            // Chromium reports the failure before its error page commits.
            tokio::time::sleep(ERROR_PAGE_COMMITS).await;
            None
        } else {
            Some(!reachable(&url).await)
        };
        let Some(webview) = app_webview(&app, &label) else {
            return;
        };
        match gone {
            Some(true) => show_offline_page(&webview, &url),
            Some(false) => {}
            None => leave_if_error_page(&webview, &url),
        }
    });
}

const ERROR_PAGE_COMMITS: Duration = Duration::from_millis(300);

/// Sends the window to the offline page if the document in it is an error
/// page: Chromium's own, or one the server answered with. The document itself
/// is asked and it leaves by itself, so a page that works, and that someone may
/// be typing in, cannot be taken away. A request beside it could not tell: the
/// server's state a moment later says nothing about a page that loaded.
fn leave_if_error_page<R: Runtime>(webview: &Webview<R>, page: &url::Url) {
    let Some(offline) = offline_page_url(APP_ORIGIN, page) else {
        return;
    };
    // Not `eval_with_callback`: the CEF runtime's crashes the app (it frees
    // the lock it is holding when the answer arrives).
    if let Err(error) = webview.eval(leave_script(&offline)) {
        tracing::warn!(%error, "renderer recovery: could not ask the page");
    }
}

fn leave_script(offline: &url::Url) -> String {
    format!(
        "if (location.protocol === 'chrome-error:' || \
         performance.getEntriesByType('navigation')[0]?.responseStatus >= 500) \
         location.replace({})",
        serde_json::Value::from(offline.as_str())
    )
}

/// Where the embedded bundle is served in the Chromium (CEF) shell, the only
/// shell that reports main-frame failures (see `lib.rs`, `window_origin`).
const APP_ORIGIN: &str = "http://tauri.localhost";

fn show_offline_page<R: Runtime>(webview: &Webview<R>, failed: &url::Url) {
    let label = webview.label();
    let Some(offline) = offline_page_url(APP_ORIGIN, failed) else {
        return;
    };
    tracing::warn!(webview = %label, url = %failed, "renderer recovery: showing offline page");
    if let Err(error) = webview.navigate(offline) {
        tracing::error!(webview = %label, %error, "renderer recovery: offline page failed");
    }
}

/// The bundled offline page (`apps/web/public/offline.html`, served under the
/// app's `/app` base), carrying the failed address in `?return=`.
fn offline_page_url(origin: &str, failed: &url::Url) -> Option<url::Url> {
    let mut page = url::Url::parse(origin)
        .ok()?
        .join("/app/offline.html")
        .ok()?;
    page.query_pairs_mut()
        .append_pair("return", failed.as_str());
    Some(page)
}

/// The address an offline page was shown for, if it is one of the app's pages.
fn page_to_return_to(offline: &url::Url) -> Option<String> {
    let (_, back) = offline.query_pairs().find(|(key, _)| key == "return")?;
    let page = url::Url::parse(&back).ok()?;
    (is_hosted_page(&page) || is_local_dev_page(&page)).then(|| back.into_owned())
}

fn is_offline_page(url: &url::Url) -> bool {
    url.path() == "/app/offline.html" || url.path() == "/offline.html"
}

/// The renderer behind `webview` is gone: reload once the backoff allows.
/// Browser tabs keep the plain one-off reload they always had.
pub fn renderer_terminated<R: Runtime>(webview: &Webview<R>) {
    if !is_app_webview(webview.label()) {
        let _ = webview.reload();
        return;
    }
    schedule(webview, "renderer process terminated");
}

fn schedule<R: Runtime>(webview: &Webview<R>, cause: &'static str) {
    let app = webview.app_handle().clone();
    let label = webview.label().to_owned();
    let Some((waiting, attempt)) = with_recovery(&app, &label, |recovery| {
        recovery
            .failed(Instant::now())
            .map(|waiting| (waiting, recovery.attempts()))
    })
    .flatten() else {
        return;
    };
    tracing::warn!(webview = %label, cause, attempt, delay_ms = waiting.delay.as_millis() as u64, "renderer recovery: reload scheduled");
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(waiting.delay).await;
        reload(&app, &label, waiting.ticket);
    });
}

fn reload<R: Runtime>(app: &AppHandle<R>, label: &str, ticket: u64) {
    let Some(webview) = app_webview(app, label) else {
        // The window closed while waiting. Forget it, so a window recreated
        // under the same label starts with a clean slate instead of a reload
        // that stays pending forever.
        if let Some(state) = app.try_state::<Recoveries>() {
            lock(&state).remove(label);
        }
        return;
    };
    let Some(last_good) = with_recovery(app, label, |recovery| {
        recovery
            .due(ticket)
            .then(|| recovery.last_good().map(str::to_owned))
    })
    .flatten() else {
        return;
    };
    // The address the page is on keeps its route; an error page's does not.
    // The offline page is not a destination: go back to the page that failed.
    let current = webview.url().ok().filter(|url| {
        !policy::is_error_page(url.as_str()) && url.scheme() != "about" && !is_offline_page(url)
    });
    let target = current.or_else(|| {
        last_good
            .as_deref()
            .and_then(|url| url::Url::parse(url).ok())
    });
    let result = match target {
        Some(url) => {
            tracing::warn!(webview = %label, %url, "renderer recovery: reloading");
            webview.navigate(url)
        }
        None => {
            tracing::warn!(webview = %label, "renderer recovery: reloading in place");
            webview.reload()
        }
    };
    if let Err(error) = result {
        tracing::error!(webview = %label, %error, "renderer recovery: reload failed");
        schedule(&webview, "reload failed");
    }
}

fn with_recovery<R: Runtime, T>(
    app: &AppHandle<R>,
    label: &str,
    f: impl FnOnce(&mut policy::Recovery) -> T,
) -> Option<T> {
    let state = app.try_state::<Recoveries>()?;
    Some(f(lock(&state).entry(label.to_owned()).or_default()))
}

/// The map holds plain counters, so a panic elsewhere cannot leave it
/// half-written; keep recovering rather than give up on a poisoned lock.
fn lock(state: &Recoveries) -> std::sync::MutexGuard<'_, HashMap<String, policy::Recovery>> {
    state
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The webview of the app window `label`. App pages are webview windows, so
/// this works without tauri's `unstable` feature (`get_webview`), which the
/// mobile and non-CEF desktop builds do not enable.
fn app_webview<R: Runtime>(app: &AppHandle<R>, label: &str) -> Option<Webview<R>> {
    app.get_webview_window(label)
        .map(|window| AsRef::<Webview<R>>::as_ref(&window).clone())
}

/// The app's pages, not the in-app browser's tabs.
fn is_app_webview(label: &str) -> bool {
    !navigation_plugin::is_browser_webview(label)
}

/// A page served by a local dev server (`devUrl`); shipped builds never need
/// the probe.
fn is_local_dev_page(url: &url::Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("localhost" | "127.0.0.1"))
}

fn is_hosted_page(url: &url::Url) -> bool {
    url::Url::parse(crate::hosted_app::HOSTED_APP_URL)
        .is_ok_and(|page| page.origin() == url.origin())
}

/// Asks twice, a second apart, so one slow answer does not reload a healthy
/// page and lose what the person was doing.
async fn reachable(url: &url::Url) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
    else {
        return true;
    };
    for attempt in 0..2 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
        if client.head(url.as_str()).send().await.is_ok() {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod offline_tests {
    use super::*;

    #[test]
    fn offline_page_carries_the_failed_address() {
        let failed = url::Url::parse("https://quewd.com/app/chat/abc?x=1").unwrap();
        let page = offline_page_url(APP_ORIGIN, &failed).unwrap();
        assert_eq!(page.path(), "/app/offline.html");
        assert_eq!(page.host_str(), Some("tauri.localhost"));
        let back: Vec<_> = page.query_pairs().collect();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].0, "return");
        assert_eq!(back[0].1, failed.as_str());
    }

    #[test]
    fn the_offline_page_returns_only_to_the_apps_own_pages() {
        let back = |page: &str| {
            let page = url::Url::parse(page).unwrap();
            page_to_return_to(&offline_page_url(APP_ORIGIN, &page).unwrap())
        };
        for page in [
            "https://quewd.com/app/#/tasks?x=1",
            "http://localhost:3000/app/",
        ] {
            assert_eq!(back(page).as_deref(), Some(page));
        }
        assert_eq!(back("https://evil.test/app/"), None);
    }

    /// The address is data in the script, whatever it contains.
    #[test]
    fn the_failed_address_cannot_add_to_the_script() {
        let page = url::Url::parse("https://quewd.com/app/#/\");alert(1);(\"").unwrap();
        let script = leave_script(&offline_page_url(APP_ORIGIN, &page).unwrap());
        assert_eq!(script.matches('"').count(), 2, "{script}");
        assert!(script.ends_with("\")"), "{script}");
    }

    /// The live page is never judged by a request made beside it.
    #[test]
    fn the_live_page_is_not_probed() {
        let probed = |url: &str| is_local_dev_page(&url::Url::parse(url).unwrap());
        assert!(probed("http://localhost:3000/app/"));
        assert!(!probed("https://quewd.com/app/#/home"));
        assert!(!probed("http://tauri.localhost/app/"));
        assert!(is_hosted_page(
            &url::Url::parse("https://quewd.com/app/#/home").unwrap()
        ));
        assert!(!is_hosted_page(
            &url::Url::parse("https://quewd.com.evil.test/app/").unwrap()
        ));
    }

    #[test]
    fn offline_page_is_recognised() {
        let page = offline_page_url(
            APP_ORIGIN,
            &url::Url::parse("http://localhost:3000/").unwrap(),
        )
        .unwrap();
        assert!(is_offline_page(&page));
        assert!(!is_offline_page(
            &url::Url::parse("http://tauri.localhost/app/home").unwrap()
        ));
    }
}
