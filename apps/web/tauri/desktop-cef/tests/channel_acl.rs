//! A web page in a browser tab must not read the app's channel data. Tauri's
//! fork lets `plugin:__TAURI_CHANNEL__|fetch` skip the ACL for every origin;
//! the vendored copy (vendor/tauri) keeps that only for the app's own pages.

use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponseBody};
use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets};
use tauri::webview::InvokeRequest;
use tauri::{WebviewUrl, WebviewWindowBuilder};

const FETCH: &str = "plugin:__TAURI_CHANNEL__|fetch";

fn fetch_from(url: &str) -> Result<InvokeResponseBody, serde_json::Value> {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let label = format!("page-{}", url.len());
    let webview = WebviewWindowBuilder::new(&app, label, WebviewUrl::App("index.html".into()))
        .build()
        .unwrap();
    let mut headers = tauri::http::HeaderMap::new();
    headers.insert("Tauri-Channel-Id", "0".parse().unwrap());
    get_ipc_response(
        &webview,
        InvokeRequest {
            cmd: FETCH.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: url.parse().unwrap(),
            body: InvokeBody::default(),
            headers,
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
}

fn refused_by_acl(answer: &Result<InvokeResponseBody, serde_json::Value>) -> bool {
    matches!(answer, Err(error) if error.to_string().contains("not allowed"))
}

#[test]
fn a_web_page_cannot_fetch_channel_data() {
    let answer = fetch_from("https://evil.test/page");
    assert!(
        refused_by_acl(&answer),
        "a remote page reached the channel-data command: {answer:?}"
    );
}

#[test]
fn the_app_still_fetches_its_channel_data() {
    let answer = fetch_from("tauri://localhost/index.html");
    assert!(
        !refused_by_acl(&answer),
        "the app's own page was refused: {answer:?}"
    );
}
