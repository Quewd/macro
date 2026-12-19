//! The MCP source over a user's connections, against connectors' fakes.
//! `cargo test -p import_quewd --features mcp-test --test mcp`
#![cfg(feature = "mcp-test")]
use connectors::fake::{FakeConnection, FakeConnectors};
use import_quewd::mcp::McpQuewdSource;
use import_quewd::{QuewdSource, SourceError};
use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::QuewdUserIdStr;
use serde_json::json;
use std::sync::Arc;

fn user() -> QuewdUserIdStr<'static> {
    QuewdUserIdStr::parse_from_str("macro|owner@example.com")
        .unwrap()
        .into_owned()
}

#[tokio::test]
async fn no_quewd_connection_is_not_connected() {
    let fake = FakeConnectors::new();
    let src = McpQuewdSource::new(Arc::new(fake.build()), user());
    assert!(matches!(
        src.call("list_brands", json!({})).await,
        Err(SourceError::NotConnected)
    ));
}

#[tokio::test]
async fn a_connected_quewd_is_reached_by_tool_name_and_text_answers_are_not_read_as_data() {
    let fake = FakeConnectors::new()
        .with_overlay("quewd", "https://quewd.com/mcp")
        .with_connection(
            &user(),
            FakeConnection::server("https://quewd.com/mcp")
                .named("Quewd")
                .with_tools(&["list_brands", "list_tasks"]),
        );
    let src = McpQuewdSource::new(Arc::new(fake.build()), user());
    // The fake server answers plain text "<server>:<tool>": the call reached it, and text that is not
    // JSON is a bad shape, never "no items".
    assert!(matches!(
        src.call("list_brands", json!({})).await,
        Err(SourceError::BadShape)
    ));
    // A tool the server does not list is not connected, never guessed.
    assert!(matches!(
        src.call("list_orders", json!({})).await,
        Err(SourceError::NotConnected)
    ));
}
