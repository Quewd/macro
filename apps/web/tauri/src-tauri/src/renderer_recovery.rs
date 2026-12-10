//! Brings a page back by itself when its renderer process dies (a crash, the
//! system reclaiming memory, the GPU or network service restarting under it)
//! or when it was left on Chromium's error page because the page's server or
//! the network was down. It reloads the last good page with a backoff until
//! the page loads again. The app's own pages only: browser tabs keep their
//! error pages.

mod policy;

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::plugin::{Builder, TauriPlugin};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Runtime, Webview};

#[derive(Default)]
struct Recoveries(Mutex<HashMap<String, policy::Recovery>>);

/// Registers the state and the page-load watch. Pair with
/// [`renderer_terminated`] in the runtime's process-termination callback.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("renderer-recovery")
        .setup(|app, _| {
            app.manage(Recoveries::default());
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if payload.event() != PageLoadEvent::Finished || !is_app_webview(webview.label()) {
                return;
            }
            let url = payload.url().to_string();
            if policy::is_error_page(&url) {
                schedule(webview, "page failed to load");
                return;
            }
            with_recovery(webview.app_handle(), webview.label(), |recovery| {
                recovery.loaded(&url)
            });
            // A dev page whose server is down finishes on Chromium's error page
            // under its own address; ask the server to tell the two apart.
            if is_local_dev_page(payload.url()) {
                let app = webview.app_handle().clone();
                let label = webview.label().to_owned();
                let probe = payload.url().clone();
                tauri::async_runtime::spawn(async move {
                    if !reachable(&probe).await
                        && let Some(webview) = app.get_webview(&label)
                    {
                        schedule(&webview, "page server unreachable");
                    }
                });
            }
        })
        .build()
}

/// The renderer behind `webview` is gone: reload once the backoff allows.
pub fn renderer_terminated<R: Runtime>(webview: &Webview<R>) {
    schedule(webview, "renderer process terminated");
}

fn schedule<R: Runtime>(webview: &Webview<R>, cause: &'static str) {
    let app = webview.app_handle().clone();
    let label = webview.label().to_owned();
    let Some((delay, attempt)) = with_recovery(&app, &label, |recovery| {
        recovery
            .failed(Instant::now())
            .map(|delay| (delay, recovery.attempts()))
    })
    .flatten() else {
        return;
    };
    tracing::warn!(webview = %label, cause, attempt, delay_ms = delay.as_millis() as u64, "renderer recovery: reload scheduled");
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(delay).await;
        reload(&app, &label);
    });
}

fn reload<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let Some(webview) = app.get_webview(label) else {
        return;
    };
    let last_good =
        with_recovery(app, label, |recovery| recovery.due().map(str::to_owned)).flatten();
    // The address the page is on keeps its route; an error page's does not.
    let current = webview
        .url()
        .ok()
        .filter(|url| !policy::is_error_page(url.as_str()) && url.scheme() != "about");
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
    let mut recoveries = state.0.lock().ok()?;
    Some(f(recoveries.entry(label.to_owned()).or_default()))
}

/// The app's pages, not the in-app browser's tabs.
fn is_app_webview(label: &str) -> bool {
    !navigation_plugin::is_browser_webview(label)
}

/// A page served by a local dev server (`devUrl`); shipped builds load the
/// embedded bundle and never need the probe.
fn is_local_dev_page(url: &url::Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("localhost" | "127.0.0.1"))
}

async fn reachable(url: &url::Url) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
    else {
        return true;
    };
    client.head(url.as_str()).send().await.is_ok()
}
