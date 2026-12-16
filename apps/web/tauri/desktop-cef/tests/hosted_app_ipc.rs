//! The release app shows `https://quewd.com/app/` as its own page
//! (`tauri.release.conf.json`). Its native commands must answer that origin
//! and no other, and must not answer it in a build that carries its own copy.

use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponseBody};
use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets};
use tauri::utils::config::FrontendDist;
use tauri::webview::InvokeRequest;
use tauri::{WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
fn ping() -> &'static str {
    "pong"
}

fn ping_from(
    page: &str,
    frontend_dist: FrontendDist,
) -> Result<InvokeResponseBody, serde_json::Value> {
    let mut context = mock_context(noop_assets());
    // A dev build of Tauri reads the same address from `devUrl` instead; run
    // with `--features tauri/custom-protocol` to take the release path.
    context.config_mut().build.dev_url = match &frontend_dist {
        FrontendDist::Url(url) if tauri::is_dev() => Some(url.clone()),
        _ => None,
    };
    context.config_mut().build.frontend_dist = Some(frontend_dist);
    let app = mock_builder()
        .invoke_handler(tauri::generate_handler![ping])
        .build(context)
        .unwrap();
    let webview = WebviewWindowBuilder::new(&app, "main", WebviewUrl::App("index.html".into()))
        .build()
        .unwrap();
    get_ipc_response(
        &webview,
        InvokeRequest {
            cmd: "ping".into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: page.parse().unwrap(),
            body: InvokeBody::default(),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
}

/// The address comes from the config the release is built with, so a change
/// there that would cut the page off from the app fails here.
fn release_dist() -> FrontendDist {
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.release.conf.json")).unwrap();
    serde_json::from_value(config["build"]["frontendDist"].clone()).unwrap()
}

#[test]
fn the_live_page_reaches_native_commands_in_the_release_app() {
    assert_eq!(release_dist().to_string(), "https://quewd.com/app/");
    let answer = ping_from("https://quewd.com/app/#/home", release_dist());
    assert!(answer.is_ok(), "{answer:?}");
}

#[test]
fn no_other_site_reaches_them() {
    for page in [
        "https://evil.test/app/",
        "https://quewd.com.evil.test/app/",
        "https://app.quewd.com/app/",
        "http://quewd.com/app/",
    ] {
        assert!(ping_from(page, release_dist()).is_err(), "{page}");
    }
}

#[test]
fn a_build_with_its_own_copy_does_not_answer_the_site() {
    let bundled = FrontendDist::Directory("../../dist".into());
    assert!(ping_from("https://quewd.com/app/", bundled).is_err());
}
