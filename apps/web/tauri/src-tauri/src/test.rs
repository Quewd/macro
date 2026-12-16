use super::{hosted_app::HOSTED_APP_URL, navigation_plugin, socket_origin};
use tauri::utils::config::FrontendDist;
use url::Url;

/// The main webview runs the app with its native commands, so a page
/// navigation loads only the app's own documents. Any other page, including
/// Pipedream Connect, opens in the system browser: the webview's navigation
/// handler cannot tell a frame from the page, so allowing a third-party
/// document anywhere would also let it replace the app.
#[test]
fn main_webview_loads_only_the_apps_own_documents() {
    let navigation = navigation_plugin(None);

    for url in [
        "https://pipedream.com/_static/connect.html",
        "https://pipedream.com/_static/connect.html?token=ctok_1&app=github",
        "https://example.com/",
        "https://macro.com/pricing",
    ] {
        assert!(
            !navigation.loads_in_webview(&Url::parse(url).unwrap()),
            "{url}"
        );
    }

    for url in [
        "tauri://localhost/index.html",
        "http://tauri.localhost/index.html",
        "https://tauri.localhost/index.html",
    ] {
        assert!(
            navigation.loads_in_webview(&Url::parse(url).unwrap()),
            "{url}"
        );
    }
}

/// If this breaks, the release app opens on an empty window.
#[test]
fn the_release_app_opens_the_live_site_as_its_own_page() {
    let dist = FrontendDist::Url(Url::parse("https://quewd.com/app/").unwrap());
    let page = super::hosted_app::page(Some(&dist));
    assert_eq!(page.as_ref().map(Url::as_str), Some(HOSTED_APP_URL));

    let navigation = navigation_plugin(page);
    let loads = |url: &str| navigation.loads_in_webview(&Url::parse(url).unwrap());
    assert!(loads("https://quewd.com/app/"));
    assert!(loads("https://quewd.com/app/#/home"));
    // The offline page is the one document still served from inside the app.
    assert!(loads("http://tauri.localhost/app/offline.html?return=x"));
    for url in [
        "https://quewd.com/",
        "https://quewd.com/auth/login/sso?idp_id=1",
        "https://app.quewd.com/app/",
        "https://macro.com/app/",
        "https://example.com/",
    ] {
        assert!(!loads(url), "{url}");
    }
}

#[test]
fn only_the_live_site_can_be_a_hosted_app() {
    for url in [
        "https://quewd.com/",
        "http://quewd.com/app/",
        "https://quewd.com.evil.test/app/",
        "https://v2.quewd.com/app/",
    ] {
        let dist = FrontendDist::Url(Url::parse(url).unwrap());
        assert_eq!(super::hosted_app::page(Some(&dist)), None, "{url}");
    }
    let bundled = FrontendDist::Directory("../../dist".into());
    assert_eq!(super::hosted_app::page(Some(&bundled)), None);
    assert_eq!(super::hosted_app::page(None), None);
}

#[test]
fn sockets_to_the_live_site_say_they_come_from_it() {
    assert_eq!(socket_origin("quewd.com"), Some("https://quewd.com"));
    assert!(socket_origin("services.macro.com").is_some());
    assert_eq!(socket_origin("quewd.com.evil.test"), None);
    assert_eq!(socket_origin("example.com"), None);
}
