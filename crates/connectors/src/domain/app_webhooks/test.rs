use hmac::{Hmac, Mac};
use serde_json::json;
use sha2::Sha256;

use super::*;

const SECRET: &str = "whsec_test_secret";
const BODY: &[u8] = br#"{"id":"evt_1","type":"charge.succeeded","created":1765450000,"data":{"object":{"id":"ch_1","description":"Order 42"}}}"#;

fn sign(secret: &str, timestamp: i64, body: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(format!("{timestamp}.").as_bytes());
    mac.update(body);
    hex::encode(mac.finalize().into_bytes())
}

#[test]
fn only_a_fresh_delivery_signed_with_the_endpoint_secret_is_trusted() {
    let now = 1_765_450_000;
    let good = format!("t={now},v1={}", sign(SECRET, now, BODY));
    assert!(stripe_signature_valid(&good, BODY, SECRET, now));
    // One of several v1 signatures may match, as while a secret rolls.
    let rolling = format!("t={now},v1={},v1={}", sign("whsec_old", now, BODY), sign(SECRET, now, BODY));
    assert!(stripe_signature_valid(&rolling, BODY, SECRET, now));

    // Another secret, a changed body, an old delivery, or no signature.
    let other = format!("t={now},v1={}", sign("whsec_other", now, BODY));
    assert!(!stripe_signature_valid(&other, BODY, SECRET, now));
    assert!(!stripe_signature_valid(&good, b"{\"id\":\"evt_2\"}", SECRET, now));
    assert!(!stripe_signature_valid(&good, BODY, SECRET, now + STRIPE_TOLERANCE_SECONDS + 1));
    assert!(!stripe_signature_valid(&format!("t={now}"), BODY, SECRET, now));
    assert!(!stripe_signature_valid("", BODY, SECRET, now));
}

#[test]
fn a_stripe_event_reads_as_its_type_about_its_object() {
    let event = stripe_event(BODY).unwrap();
    assert_eq!(event.delivery_id, "evt_1");
    assert_eq!(event.kind, "charge.succeeded");
    assert_eq!(event.item_id, "ch_1");
    assert_eq!(event.title.as_deref(), Some("Order 42"));
    assert!(stripe_event(b"not json").is_none());
    assert!(stripe_event(br#"{"id":"evt_1","type":"x"}"#).is_none());
}

#[test]
fn registration_follows_the_write_tools_schema_and_reads_back_the_secret() {
    let operation_style = json!({ "properties": {
        "stripe_api_operation_id": {}, "parameters": {}, "confirm": {},
    } });
    let arguments = stripe_register_arguments(&operation_style, "https://api.example.com/hook");
    assert_eq!(arguments["stripe_api_operation_id"], "PostWebhookEndpoints");
    assert_eq!(arguments["confirm"], true);
    assert_eq!(arguments["parameters"]["url"], "https://api.example.com/hook");
    let plain = stripe_register_arguments(&json!({ "properties": { "parameters": {} } }), "u");
    assert!(!plain.contains_key("stripe_api_operation_id"));

    let output = json!({ "result": { "object": "webhook_endpoint", "id": "we_1", "secret": "whsec_abc" } });
    assert_eq!(
        registered_endpoint(&output),
        Some(("we_1".to_owned(), "whsec_abc".to_owned()))
    );
    assert_eq!(registered_endpoint(&json!({ "id": "we_1" })), None);
}

#[test]
fn listing_prefers_the_apps_own_tool_and_only_fillable_ones() {
    let any = json!({ "type": "object" });
    let needs_team = json!({ "type": "object", "required": ["teamId"] });
    let needs_query = json!({ "type": "object", "required": ["query"] });
    let tools = vec![
        ("Linear", "get_issue", any.clone()),
        ("Linear", "list_teams", any.clone()),
        ("Linear", "list_issues", any.clone()),
    ];
    let (server, tool, arguments) = listing_tool("linear", &tools).unwrap();
    assert_eq!((server, tool), ("Linear", "list_issues"));
    assert!(arguments.is_empty());

    // An unknown app falls back to any tool that lists and needs nothing.
    let tools = vec![
        ("Acme", "list_projects", needs_team.clone()),
        ("Acme", "list_tickets", any.clone()),
    ];
    assert_eq!(listing_tool("acme", &tools).unwrap().1, "list_tickets");

    // A required query is filled with an empty one; anything else is not.
    let tools = vec![("Notion", "notion-search", needs_query)];
    let (_, _, arguments) = listing_tool("notion", &tools).unwrap();
    assert_eq!(arguments["query"], "");
    assert!(listing_tool("acme", &[("Acme", "list_x", needs_team)]).is_none());
}

#[test]
fn a_tools_output_is_its_structured_content_or_json_text() {
    use rmcp::model::{CallToolResult, ContentBlock as Content};
    let structured = CallToolResult::structured(json!({ "issues": [] }));
    assert_eq!(output_value(structured), Some(json!({ "issues": [] })));
    let text = CallToolResult::success(vec![Content::text(r#"[{"id":"a"}]"#)]);
    assert_eq!(output_value(text), Some(json!([{ "id": "a" }])));
    assert_eq!(output_value(CallToolResult::success(vec![Content::text("hello")])), None);
    assert_eq!(output_value(CallToolResult::error(vec![Content::text("[]")])), None);
}
