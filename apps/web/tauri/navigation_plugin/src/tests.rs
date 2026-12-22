use super::*;
use crate::scheme::QuewdScheme;

/// Mirrors the app's real config: the allowlist holds only the SPA's own
/// origins, and the macro hosts are app-link hosts.
fn test_plugin() -> QuewdNavigationPlugin {
    QuewdNavigationPlugin::new(&[
        "tauri://localhost",
        "http://tauri.localhost",
        "http://localhost:3000",
    ])
    .unwrap()
    .with_app_link_hosts(&["quewd.com", "dev.quewd.com", "staging.quewd.com"])
}

#[test]
fn get_destination_app_link_for_quewd_app_path() {
    let plugin = test_plugin();
    let url = Url::parse("https://quewd.com/app/component/doc123").unwrap();
    match plugin.get_destination(&url) {
        NavigationOutput::AppLink(scheme) => {
            assert_eq!(scheme.path(), "/component/doc123");
            assert_eq!(scheme.query(), None);
        }
        other => panic!("expected AppLink, got {other:?}"),
    }
}

#[test]
fn get_destination_app_link_preserves_query() {
    let plugin = test_plugin();
    let url = Url::parse("https://dev.quewd.com/app/component/doc123?foo=bar").unwrap();
    match plugin.get_destination(&url) {
        NavigationOutput::AppLink(scheme) => {
            assert_eq!(scheme.path(), "/component/doc123");
            assert_eq!(scheme.query(), Some("foo=bar"));
        }
        other => panic!("expected AppLink, got {other:?}"),
    }
}

#[test]
fn get_destination_app_link_strips_www() {
    let plugin = test_plugin();
    let url = Url::parse("https://www.quewd.com/app/component/doc123").unwrap();
    assert!(matches!(
        plugin.get_destination(&url),
        NavigationOutput::AppLink(_)
    ));
}

#[test]
fn get_destination_external_for_non_app_path_on_quewd_host() {
    let plugin = test_plugin();
    for url in ["https://quewd.com/pricing", "https://dev.quewd.com/pricing"] {
        assert!(
            matches!(
                plugin.get_destination(&Url::parse(url).unwrap()),
                NavigationOutput::External(_)
            ),
            "{url}"
        );
    }
}

#[test]
fn get_destination_external_for_app_path_on_foreign_host() {
    let plugin = test_plugin();
    let url = Url::parse("https://auth-service.quewd.com/app/component/doc123").unwrap();
    assert!(matches!(
        plugin.get_destination(&url),
        NavigationOutput::External(_)
    ));
}

#[test]
fn get_destination_internal_for_spa_origins() {
    let plugin = test_plugin();
    for url in [
        "tauri://localhost/index.html",
        "http://tauri.localhost/index.html",
        "http://localhost:3000/component/abc",
    ] {
        assert!(
            matches!(
                plugin.get_destination(&Url::parse(url).unwrap()),
                NavigationOutput::Internal
            ),
            "{url}"
        );
    }
}

/// If an app-link host is ever (re-)added to the allowlist, `/app` paths must
/// still be routed as app links instead of full-page loading the remote site
/// in the webview — the app-link check runs before the allowlist.
#[test]
fn get_destination_app_link_wins_over_allowlist() {
    let plugin = QuewdNavigationPlugin::new(&["https://quewd.com"])
        .unwrap()
        .with_app_link_hosts(&["quewd.com"]);
    let app_url = Url::parse("https://quewd.com/app/component/doc123").unwrap();
    assert!(matches!(
        plugin.get_destination(&app_url),
        NavigationOutput::AppLink(_)
    ));
    let site_url = Url::parse("https://quewd.com/pricing").unwrap();
    assert!(matches!(
        plugin.get_destination(&site_url),
        NavigationOutput::Internal
    ));
}

#[test]
fn get_destination_no_app_link_hosts_keeps_old_behavior() {
    let plugin = QuewdNavigationPlugin::new(&["https://quewd.com"]).unwrap();
    let url = Url::parse("https://quewd.com/app/component/doc123").unwrap();
    assert!(matches!(
        plugin.get_destination(&url),
        NavigationOutput::Internal
    ));
}

#[test]
fn popup_and_main_frame_share_external_url_policy() {
    let plugin = test_plugin();
    for input in [
        "https://github.com/Quewd/macro/pull/7858",
        "http://example.com/",
        "mailto:hello@example.com",
        "tel:+15551234567",
        "codex://new?prompt=hello",
        "cursor://anysphere.cursor-deeplink/prompt?text=hello",
        "zed://agent?prompt=hello",
    ] {
        let url = Url::parse(input).unwrap();
        for destination in [
            plugin.get_destination(&url),
            plugin.new_window_destination(&url),
        ] {
            match destination {
                NavigationOutput::External(external) => assert_eq!(external.0.as_ref(), &url),
                other => panic!("expected External for {url}, got {other:?}"),
            }
        }
    }
}

#[test]
fn popup_app_links_include_same_origin_and_quewd_scheme() {
    let plugin = test_plugin();
    for input in [
        "https://quewd.com/app/mail?view=all",
        "https://dev.quewd.com/app/mail?view=all",
        "https://www.quewd.com/app/mail?view=all",
        "quewd:///mail?view=all",
        "macro:///mail?view=all",
        "tauri://localhost/app/mail?view=all",
        "http://tauri.localhost/app/mail?view=all",
        "http://localhost:3000/app/mail?view=all",
        "tauri://localhost/mail?view=all",
        "http://localhost:3000/mail?view=all",
    ] {
        let url = Url::parse(input).unwrap();
        match plugin.new_window_destination(&url) {
            NavigationOutput::AppLink(scheme) => {
                assert_eq!(scheme.path(), "/mail", "{url}");
                assert_eq!(scheme.query(), Some("view=all"), "{url}");
            }
            other => panic!("expected AppLink for {url}, got {other:?}"),
        }
    }
}

#[test]
fn standalone_html_popup_remains_internal_and_is_allowed() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tauri::Listener;

    let app = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let received = Arc::new(AtomicUsize::new(0));
    let events = received.clone();
    app.listen("navigate", move |_| {
        events.fetch_add(1, Ordering::Relaxed);
    });

    let plugin = test_plugin();
    for input in [
        "http://localhost:3000/billing-lab.html",
        "http://localhost:3000/billing-lab.html?scenario=paid#details",
        "tauri://localhost/billing-lab.html",
        "http://tauri.localhost/another-document.html",
    ] {
        let url = Url::parse(input).unwrap();
        assert!(
            matches!(
                plugin.new_window_destination(&url),
                NavigationOutput::Internal
            ),
            "{url}"
        );
        assert!(
            matches!(
                plugin.on_new_window(app.handle(), &url),
                tauri::webview::NewWindowResponse::Allow
            ),
            "{url}"
        );
    }
    assert_eq!(received.load(Ordering::Relaxed), 0);
}

#[test]
fn standalone_html_does_not_bypass_origin_policy() {
    let plugin = test_plugin();
    for input in [
        "https://example.com/billing-lab.html",
        "http://localhost:9999/billing-lab.html",
    ] {
        assert!(
            matches!(
                plugin.new_window_destination(&Url::parse(input).unwrap()),
                NavigationOutput::External(_)
            ),
            "{input}"
        );
    }
    assert!(matches!(
        plugin.new_window_destination(&Url::parse("file:///etc/billing-lab.html").unwrap()),
        NavigationOutput::Blocked
    ));
}

#[test]
fn browser_only_urls_and_untrusted_local_files_are_blocked() {
    let plugin = test_plugin();
    for input in [
        "about:blank",
        "javascript:alert(1)",
        "data:text/html,test",
        "blob:tauri://localhost/123",
        "file:///etc/passwd",
    ] {
        let url = Url::parse(input).unwrap();
        assert!(
            matches!(plugin.get_destination(&url), NavigationOutput::Blocked),
            "{url}"
        );
        assert!(
            matches!(
                plugin.new_window_destination(&url),
                NavigationOutput::Blocked
            ),
            "{url}"
        );
    }
}

#[test]
fn popup_app_link_emits_once_and_never_creates_a_webview() {
    use std::sync::Mutex;
    use tauri::Listener;

    let app = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let received = Arc::new(Mutex::new(Vec::new()));
    let events = received.clone();
    app.listen("navigate", move |event| {
        events
            .lock()
            .unwrap()
            .push(serde_json::from_str::<serde_json::Value>(event.payload()).unwrap());
    });

    let response = test_plugin().on_new_window(
        app.handle(),
        &Url::parse("https://quewd.com/app/mail?view=all").unwrap(),
    );

    assert!(matches!(response, tauri::webview::NewWindowResponse::Deny));
    assert_eq!(
        *received.lock().unwrap(),
        vec![serde_json::json!({"path": "/mail", "query": "view=all"})],
    );
    assert!(app.webview_windows().is_empty());

    received.lock().unwrap().clear();
    test_plugin().on_new_window(
        app.handle(),
        &Url::parse("https://quewd.com/app/booking/id#token").unwrap(),
    );
    assert_eq!(
        *received.lock().unwrap(),
        vec![serde_json::json!({"path": "/booking/id", "query": "", "fragment": "token"})],
    );
}

#[test]
fn open_external_routes_app_links_and_leaves_standalone_documents_to_the_page() {
    use std::sync::Mutex;
    use tauri::Listener;

    let app = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let received = Arc::new(Mutex::new(Vec::new()));
    let events = received.clone();
    app.listen("navigate", move |event| {
        events
            .lock()
            .unwrap()
            .push(serde_json::from_str::<serde_json::Value>(event.payload()).unwrap());
    });
    let plugin = test_plugin();

    assert!(plugin.open_external(
        app.handle(),
        &Url::parse("https://quewd.com/app/mail?view=all").unwrap(),
    ));
    assert_eq!(
        *received.lock().unwrap(),
        vec![serde_json::json!({"path": "/mail", "query": "view=all"})],
    );

    assert!(plugin.open_external(app.handle(), &Url::parse("javascript:alert(1)").unwrap()));
    assert!(!plugin.open_external(
        app.handle(),
        &Url::parse("http://tauri.localhost/presenter.html").unwrap(),
    ));
    assert_eq!(received.lock().unwrap().len(), 1);
    assert!(app.webview_windows().is_empty());
}

#[test]
fn blocked_popup_neither_opens_nor_emits_navigation() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tauri::Listener;

    let app = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let received = Arc::new(AtomicUsize::new(0));
    let events = received.clone();
    app.listen("navigate", move |_| {
        events.fetch_add(1, Ordering::Relaxed);
    });
    // No opener plugin is installed: browser-only URLs must never reach it.
    let response = test_plugin().on_new_window(app.handle(), &Url::parse("about:blank").unwrap());
    assert!(matches!(response, tauri::webview::NewWindowResponse::Deny));
    assert_eq!(received.load(Ordering::Relaxed), 0);
}

/// Only the webview's own origins load in place. App links go to the SPA
/// router, other pages to the system, and browser-only URLs nowhere.
#[test]
fn only_the_webviews_own_origins_load_in_the_webview() {
    let plugin = test_plugin();
    for input in [
        "tauri://localhost/index.html",
        "http://tauri.localhost/index.html",
        "http://localhost:3000/component/abc",
    ] {
        assert!(
            plugin.loads_in_webview(&Url::parse(input).unwrap()),
            "{input}"
        );
    }
    for input in [
        "https://quewd.com/app/component/doc123",
        "https://pipedream.com/_static/connect.html?token=ctok_1&app=github",
        "https://example.com/",
        "about:blank",
        "file:///etc/passwd",
    ] {
        assert!(
            !plugin.loads_in_webview(&Url::parse(input).unwrap()),
            "{input}"
        );
    }
}

#[test]
fn quewd_scheme_parses_the_same_as_quewd_scheme() {
    for rest in [
        ":///mail?view=all",
        "://app/settings",
        ":///component/doc123#token",
    ] {
        let quewd = QuewdScheme::new(Url::parse(&format!("quewd{rest}")).unwrap()).unwrap();
        let macro_ = QuewdScheme::new(Url::parse(&format!("macro{rest}")).unwrap()).unwrap();
        assert_eq!(quewd.scheme(), "quewd");
        assert_eq!(quewd.host_str(), macro_.host_str(), "{rest}");
        assert_eq!(quewd.path(), macro_.path(), "{rest}");
        assert_eq!(quewd.query(), macro_.query(), "{rest}");
        assert_eq!(quewd.fragment(), macro_.fragment(), "{rest}");
    }
    assert!(QuewdScheme::new(Url::parse("https://quewd.com/app").unwrap()).is_err());
}

#[test]
fn from_url_reads_a_quewd_universal_link() {
    let url = Url::parse("https://quewd.com/app/component/doc123?foo=bar").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.scheme(), "quewd");
    assert_eq!(result.path(), "/component/doc123");
    assert_eq!(result.query(), Some("foo=bar"));
}

#[test]
fn from_url_extracts_correct_path_from_universal_link() {
    let url = Url::parse("https://quewd.com/app/component/doc123").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/component/doc123");
    assert_eq!(result.query(), None);
}

#[test]
fn from_url_extracts_path_and_query_from_universal_link() {
    let url = Url::parse("https://quewd.com/app/component/doc123?foo=bar").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/component/doc123");
    assert_eq!(result.query(), Some("foo=bar"));
}

#[test]
fn from_url_keeps_the_fragment_of_a_universal_link() {
    let url = Url::parse("https://quewd.com/app/booking/id?foo=bar#token").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/booking/id");
    assert_eq!(result.query(), Some("foo=bar"));
    assert_eq!(result.fragment(), Some("token"));
}

#[test]
fn from_url_reads_the_route_from_a_webview_fragment() {
    let url = Url::parse("tauri://localhost/#/app/booking/id#token").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/booking/id");
    assert_eq!(result.fragment(), Some("token"));

    let url = Url::parse("tauri://localhost/#/mail?view=all").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/mail");
    assert_eq!(result.query(), Some("view=all"));
    assert_eq!(result.fragment(), None);
}

#[test]
fn from_url_strips_bare_app_path() {
    let url = Url::parse("https://quewd.com/app").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/");
}

#[test]
fn from_url_handles_nested_path() {
    let url = Url::parse("https://quewd.com/app/component/nested/path/here").unwrap();
    let result = QuewdScheme::from_url(&url).unwrap();
    assert_eq!(result.path(), "/component/nested/path/here");
}

#[test]
fn transform_external_url_adds_is_mobile_when_query_exists() {
    let url = Url::parse("https://example.com/path?foo=bar").unwrap();
    let result = transform_external_url(url);
    assert_eq!(
        result.query_pairs().find(|(k, _)| k == "is_mobile"),
        Some((Cow::Borrowed("is_mobile"), Cow::Borrowed("true")))
    );
}

#[test]
fn transform_external_url_no_query_does_not_add_is_mobile() {
    let url = Url::parse("https://example.com/path").unwrap();
    let result = transform_external_url(url);
    assert_eq!(result.query_pairs().find(|(k, _)| k == "is_mobile"), None);
}

#[test]
fn transform_external_url_preserves_existing_is_mobile_true() {
    let url = Url::parse("https://example.com/path?is_mobile=true").unwrap();
    let result = transform_external_url(url);
    let is_mobile_count = result
        .query_pairs()
        .filter(|(k, _)| k == "is_mobile")
        .count();
    assert_eq!(is_mobile_count, 1);
    assert_eq!(
        result.query_pairs().find(|(k, _)| k == "is_mobile"),
        Some((Cow::Borrowed("is_mobile"), Cow::Borrowed("true")))
    );
}

#[test]
fn transform_external_url_preserves_existing_is_mobile_false() {
    let url = Url::parse("https://example.com/path?is_mobile=false").unwrap();
    let result = transform_external_url(url);
    let is_mobile_count = result
        .query_pairs()
        .filter(|(k, _)| k == "is_mobile")
        .count();
    assert_eq!(is_mobile_count, 1);
    assert_eq!(
        result.query_pairs().find(|(k, _)| k == "is_mobile"),
        Some((Cow::Borrowed("is_mobile"), Cow::Borrowed("false")))
    );
}

#[test]
fn transform_external_url_preserves_other_query_params() {
    let url = Url::parse("https://example.com/path?foo=bar&baz=qux").unwrap();
    let result = transform_external_url(url);
    assert_eq!(
        result.query_pairs().find(|(k, _)| k == "foo"),
        Some((Cow::Borrowed("foo"), Cow::Borrowed("bar")))
    );
    assert_eq!(
        result.query_pairs().find(|(k, _)| k == "baz"),
        Some((Cow::Borrowed("baz"), Cow::Borrowed("qux")))
    );
    assert_eq!(
        result.query_pairs().find(|(k, _)| k == "is_mobile"),
        Some((Cow::Borrowed("is_mobile"), Cow::Borrowed("true")))
    );
}

/// Must not break: a typed web address loads only in an in-app browser
/// webview, never in the app's own webview, and a browser webview loads only
/// web pages, never the app or a local file.
#[test]
fn web_pages_load_only_in_browser_webviews() {
    let plugin = test_plugin();
    let page = Url::parse("https://the-internet.herokuapp.com/login").unwrap();

    // The app's webview keeps the app policy: a web page never loads there.
    assert_eq!(plugin.browser_navigation("main", &page), None);
    assert!(!plugin.loads_in_webview(&page));

    // A browser webview loads web pages in place.
    for label in ["quewd-browser-1f6c", "quewd-browser-x"] {
        assert_eq!(
            plugin.browser_navigation(label, &page),
            Some(true),
            "{label}"
        );
        assert_eq!(
            plugin.browser_navigation(label, &Url::parse("about:blank").unwrap()),
            Some(true)
        );
    }

    // ...and nothing that is the app or the disk.
    for input in [
        "tauri://localhost/index.html",
        "http://tauri.localhost/index.html",
        "http://localhost:3000/app",
        "file:///etc/passwd",
        "quewd://app/settings",
        "macro://app/settings",
        "javascript:alert(1)",
        "data:text/html,hi",
    ] {
        assert_eq!(
            plugin.browser_navigation("quewd-browser-1f6c", &Url::parse(input).unwrap()),
            Some(false),
            "{input}"
        );
    }

    // Only a named browser view counts; the bare prefix or a look-alike does not.
    for label in [
        "quewd-browser-",
        "main",
        "quewd-browserx",
        "popup-quewd-browser-1",
    ] {
        assert_eq!(plugin.browser_navigation(label, &page), None, "{label}");
    }
}

/// The release app's config: the live site is the app's own page.
fn hosted_plugin() -> QuewdNavigationPlugin {
    QuewdNavigationPlugin::new(&["http://tauri.localhost"])
        .unwrap()
        .with_app_link_hosts(&["quewd.com", "app.quewd.com", "macro.com"])
        .with_hosted_app(Url::parse("https://quewd.com/app/").unwrap())
}

fn destination(plugin: &QuewdNavigationPlugin, url: &str) -> &'static str {
    match plugin.get_destination(&Url::parse(url).unwrap()) {
        NavigationOutput::External(_) => "system browser",
        NavigationOutput::Internal => "page",
        NavigationOutput::AppLink(_) => "router",
        NavigationOutput::Blocked => "blocked",
    }
}

/// If this breaks, the release app opens on an empty window.
#[test]
fn hosted_app_loads_the_live_page_as_its_own() {
    let plugin = hosted_plugin();
    for url in [
        "https://quewd.com/app",
        "https://quewd.com/app/",
        "https://quewd.com/app/#/home",
        "https://quewd.com/app/?upgrade=true#/home",
        "https://quewd.com/app/index.html",
        "https://quewd.com/app/teleprompter-screen.html",
    ] {
        assert_eq!(destination(&plugin, url), "page", "{url}");
    }
}

#[test]
fn hosted_app_sends_links_to_its_screens_to_the_router() {
    let plugin = hosted_plugin();
    for url in [
        "https://quewd.com/app/channel/abc?message=1",
        "https://www.quewd.com/app/channel/abc",
        "https://app.quewd.com/app/channel/abc",
        "https://macro.com/app/channel/abc",
        "quewd:///inbox-link-callback?link_id=1",
        "macro:///inbox-link-callback?link_id=1",
    ] {
        assert_eq!(destination(&plugin, url), "router", "{url}");
    }
}

#[test]
fn hosted_app_never_loads_another_page() {
    let plugin = hosted_plugin();
    for url in [
        "https://quewd.com/",
        "https://quewd.com/apple",
        "https://quewd.com/auth/login/sso?idp_id=1",
        "https://quewd.com/local-storage/bucket/page.html",
        "https://quewd.com.evil.test/app/",
        "https://evil.test/app/",
        "https://quewd.com:8443/app/",
        "http://quewd.com:8080/",
        "https://user@evil.test/app/",
    ] {
        assert_ne!(destination(&plugin, url), "page", "{url}");
    }
    // Same host without TLS: anyone on the network could answer it.
    assert_ne!(destination(&plugin, "http://quewd.com/app/"), "page");
    // Encoded or dotted paths normalise before the check.
    assert_ne!(
        destination(&plugin, "https://quewd.com/app/../x.html"),
        "page"
    );
    assert_ne!(
        destination(&plugin, "https://quewd.com/app/%2e%2e/x.html"),
        "page"
    );
}

#[test]
fn hosted_app_new_windows_do_not_open_a_second_app() {
    let plugin = hosted_plugin();
    for url in [
        "https://quewd.com/app/",
        "https://quewd.com/app/channel/abc",
    ] {
        assert!(
            matches!(
                plugin.new_window_destination(&Url::parse(url).unwrap()),
                NavigationOutput::AppLink(_)
            ),
            "{url}"
        );
    }
}

/// Tauri answers the hosted origin's native calls, so an in-app browser tab
/// must never load any page of it.
#[test]
fn browser_tabs_never_load_the_hosted_origin() {
    let plugin = hosted_plugin();
    let tab = |url: &str| plugin.browser_navigation("quewd-browser-1", &Url::parse(url).unwrap());
    for url in [
        "https://quewd.com/",
        "https://quewd.com/app/",
        "https://quewd.com/local-storage/bucket/page.html",
        "http://tauri.localhost/",
    ] {
        assert_eq!(tab(url), Some(false), "{url}");
    }
    assert_eq!(tab("https://example.com/"), Some(true));
}

#[test]
fn builds_with_their_own_pages_still_route_the_site_in_app() {
    // Without quewd.com as an app link host the site is just another website.
    let no_links = QuewdNavigationPlugin::new(&["tauri://localhost"]).unwrap();
    assert_eq!(
        destination(&no_links, "https://quewd.com/app/"),
        "system browser"
    );
    let bundled = QuewdNavigationPlugin::new(&["tauri://localhost"])
        .unwrap()
        .with_app_link_hosts(&["quewd.com"]);
    assert_eq!(destination(&bundled, "https://quewd.com/app/"), "router");
}
