#[path = "../build_checks/hosted_release.rs"]
mod hosted_release;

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
        "https://quewd.com/static-file/uploaded.html",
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

fn allowed_http_urls(capability: &str) -> Vec<String> {
    let capability: serde_json::Value = serde_json::from_str(capability).unwrap();
    capability["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|permission| permission["identifier"] == "http:default")
        .flat_map(|permission| permission["allow"].as_array().unwrap())
        .map(|entry| entry["url"].as_str().unwrap().to_owned())
        .collect()
}

/// Native requests carry the signed-in cookies, so only the build that shows
/// the live site may send them to all of it.
#[test]
fn only_the_hosted_app_may_request_the_whole_live_site() {
    let everyone = allowed_http_urls(include_str!("../capabilities/default.json"));
    for site in ["https://quewd.com", "https://v2-api.quewd.com"] {
        assert!(!everyone.iter().any(|url| url == site), "{site}");
    }
    assert_eq!(
        allowed_http_urls(super::hosted_app::CAPABILITY),
        ["https://quewd.com", "https://v2-api.quewd.com"]
    );
}

/// If this breaks, people install an app that can never update itself.
#[test]
fn a_hosted_release_cannot_be_built_with_updates_off() {
    let release = |enabled: bool, build: u64, key: &str| {
        serde_json::json!({ "plugins": {
            "desktop-update": { "enabled": enabled },
            "macro-bundle-updater": { "nativeBuild": build },
            "updater": { "pubkey": key, "endpoints": ["https://cdn.example.test/latest.json"] },
        }})
    };
    let check = hosted_release::check;
    assert!(check(&release(true, 202612160000, "key"), "release").is_ok());
    assert!(check(&release(false, 202612160000, "key"), "release").is_err());
    assert!(check(&release(true, 0, "key"), "release").is_err());
    assert!(check(&release(true, 202612160000, ""), "release").is_err());
    assert!(check(&serde_json::json!({}), "release").is_err());
    assert!(check(&serde_json::json!({}), "debug").is_ok());
}
