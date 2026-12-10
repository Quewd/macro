use std::sync::{Arc, Mutex as StdMutex};

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use super::*;

pub(crate) const KEY: &str = "agent:main:photon:dm:any;-;+15550000000";
const GROUP_KEY: &str = "agent:main:photon:group:g1";

/// A fake `hermes mcp-serve` on a pipe that records every tool it is asked
/// to call.
pub(crate) fn fake_hermes(calls: Arc<StdMutex<Vec<String>>>) -> Hermes {
    Hermes::new(Arc::new(move || {
        let (client, server) = tokio::io::duplex(1 << 16);
        let (server_read, mut server_write) = tokio::io::split(server);
        let calls = calls.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(server_read).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let request: Value = serde_json::from_str(&line).unwrap();
                let Some(id) = request.get("id").cloned() else {
                    continue;
                };
                let result = match request["method"].as_str().unwrap() {
                    "initialize" => json!({"protocolVersion": "2025-06-18", "capabilities": {}}),
                    "tools/call" => {
                        let name = request["params"]["name"].as_str().unwrap().to_owned();
                        let record = if name == "messages_send" {
                            format!("messages_send {}", request["params"]["arguments"])
                        } else {
                            name.clone()
                        };
                        calls.lock().unwrap().push(record);
                        // A Hermes that takes a send and dies before answering.
                        if name == "messages_send"
                            && request["params"]["arguments"]["target"]
                                .as_str()
                                .is_some_and(|t| t.ends_with(":drop"))
                        {
                            return;
                        }
                        let body = match name.as_str() {
                            "conversations_list" => json!({"conversations": [
                                {"session_key": KEY, "platform": "photon", "display_name": "any;-;+15550000000", "user_name": "+15550000000", "updated_at": "2026-12-08T07:11:46"},
                                {"session_key": "agent:main:local:dm:x", "platform": "tui", "display_name": ""},
                                {"session_key": GROUP_KEY, "platform": "photon", "display_name": "Family"},
                                {"session_key": "agent:main:photon:dm:twice", "platform": "photon", "display_name": "Twice"},
                                {"session_key": "agent:main:photon:dm:drop", "platform": "photon", "display_name": "Drop"}
                            ]}),
                            "messages_read" => json!({"messages": [
                                {"role": "user", "content": "hi", "timestamp": "2026-12-08T07:10:00"},
                                {"role": "assistant", "content": "key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ", "timestamp": "2026-12-08T07:11:00"}
                            ]}),
                            "channels_list" => json!({"count": 1, "channels": [
                                {"target": "photon:any;-;+15550000000", "platform": "photon", "name": "+15550000000", "chat_type": "dm"},
                                {"target": "photon:g1", "platform": "photon", "name": "Family", "chat_type": "group"},
                                {"target": "photon:twice", "platform": "photon", "name": "Twice", "chat_type": "dm"},
                                {"target": "photon:twice", "platform": "photon", "name": "Twice again", "chat_type": "dm"},
                                {"target": "photon:drop", "platform": "photon", "name": "Drop", "chat_type": "dm"}
                            ]}),
                            _ => json!({"sent": true}),
                        };
                        let wrapped = json!({"result": body.to_string()}).to_string();
                        json!({"content": [{"type": "text", "text": wrapped}]})
                    }
                    _ => json!({}),
                };
                let mut out =
                    serde_json::to_vec(&json!({"jsonrpc": "2.0", "id": id, "result": result}))
                        .unwrap();
                out.push(b'\n');
                server_write.write_all(&out).await.unwrap();
            }
        });
        let (client_read, client_write) = tokio::io::split(client);
        Ok(Connection::new(
            Box::new(client_read),
            Box::new(client_write),
            None,
        ))
    }))
}

#[tokio::test]
async fn lists_conversations_and_reads_one_with_secrets_masked() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    let conversations = hermes.conversations().await.unwrap();
    assert_eq!(conversations.len(), 5);
    assert_eq!(conversations[0].name, "+15550000000");
    assert_eq!(
        conversations[1].name, "tui",
        "a nameless chat is named for its platform"
    );

    let messages = hermes.messages(KEY).await.unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].text, "hi");
    assert!(
        !messages[1].text.contains("abcdefghijklmnop"),
        "secrets are masked"
    );
}

#[tokio::test]
async fn an_unlisted_key_is_refused_without_reading() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    assert!(matches!(
        hermes.messages("agent:main:other").await,
        Err(HermesError::NotFound)
    ));
    assert!(!calls.lock().unwrap().contains(&"messages_read".to_owned()));
}

#[tokio::test]
async fn reading_never_sends_a_message() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    hermes.conversations().await.unwrap();
    hermes.messages(KEY).await.unwrap();
    for tool in ["messages_send", "permissions_respond", "events_poll"] {
        assert!(matches!(
            hermes
                .call(tool, json!({"session_key": KEY, "text": "x"}))
                .await,
            Err(HermesError::NotAllowed(_))
        ));
    }
    let called = calls.lock().unwrap().clone();
    assert!(
        called
            .iter()
            .all(|tool| READ_TOOLS.contains(&tool.as_str())),
        "only read tools reached Hermes: {called:?}"
    );
}

fn sends(calls: &Arc<StdMutex<Vec<String>>>) -> Vec<String> {
    calls
        .lock()
        .unwrap()
        .iter()
        .filter(|c| c.starts_with("messages_send"))
        .cloned()
        .collect()
}

#[tokio::test]
async fn send_replies_to_the_conversations_own_channel() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    let sent = hermes.send(KEY, "on my way").await.unwrap();
    assert_eq!(sent.target, "photon:any;-;+15550000000");
    assert_eq!(sent.chat_type, "dm");
    let sent = sends(&calls);
    assert_eq!(sent.len(), 1);
    let args: Value = serde_json::from_str(sent[0].trim_start_matches("messages_send ")).unwrap();
    assert_eq!(args["target"], "photon:any;-;+15550000000");
    assert_eq!(args["message"], "on my way");
}

#[tokio::test]
async fn bad_sends_are_refused_and_send_nothing() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    assert!(matches!(
        hermes.send(KEY, "   ").await,
        Err(HermesError::BadText)
    ));
    assert!(matches!(
        hermes.send(KEY, &"x".repeat(SEND_LIMIT + 1)).await,
        Err(HermesError::BadText)
    ));
    assert!(matches!(
        hermes.send("agent:main:other:dm:x", "hi").await,
        Err(HermesError::NotFound)
    ));
    assert!(
        matches!(
            hermes.send("agent:main:local:dm:x", "hi").await,
            Err(HermesError::NoChannel)
        ),
        "a conversation Hermes lists no channel for cannot be sent to"
    );
    assert!(sends(&calls).is_empty());
}

#[tokio::test]
async fn quewd_gets_the_read_only_hermes_tools_by_name() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    hermes.tool("events_poll", json!({})).await.unwrap();
    assert!(calls.lock().unwrap().contains(&"events_poll".to_owned()));
    for bad in ["", "../x", "a b", &"x".repeat(65)] {
        assert!(matches!(
            hermes.tool(bad, json!({})).await,
            Err(HermesError::BadTool)
        ));
    }
}

#[tokio::test]
async fn the_exact_channel_or_nothing() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    let group = hermes.send(GROUP_KEY, "hi all").await.unwrap();
    assert_eq!(
        (group.target.as_str(), group.chat_type.as_str()),
        ("photon:g1", "group")
    );
    // Same chat id, wrong chat type: Hermes lists g1 only as a group.
    assert!(matches!(
        hermes.send("agent:main:photon:dm:g1", "hi").await,
        Err(HermesError::NotFound | HermesError::NoChannel)
    ));
    assert!(matches!(
        hermes.send("agent:main:photon:dm:twice", "hi").await,
        Err(HermesError::Ambiguous)
    ));
    assert_eq!(sends(&calls).len(), 1, "only the group send went out");
}

#[tokio::test]
async fn a_send_without_an_answer_is_unknown_not_failed() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    assert!(matches!(
        hermes.send("agent:main:photon:dm:drop", "hi").await,
        Err(HermesError::Unknown)
    ));
    assert_eq!(sends(&calls).len(), 1, "tried once, never retried");
}

/// The generic tool route must not be a way around `send`'s one-channel rule,
/// cap and audit, nor a way to answer approvals Hermes holds for its owner.
#[tokio::test]
async fn the_tool_route_never_sends_or_answers_approvals() {
    let calls = Arc::new(StdMutex::new(Vec::new()));
    let hermes = fake_hermes(calls.clone());
    for name in [
        SEND_TOOL,
        "approvals_respond",
        "permissions_respond",
        "skills_run",
    ] {
        assert!(
            matches!(
                hermes
                    .tool(name, json!({"target": "telegram:1", "message": "hi"}))
                    .await,
                Err(HermesError::NotAllowed(_))
            ),
            "{name} went through the generic tool route"
        );
    }
    assert!(sends(&calls).is_empty(), "a message went out");
    assert!(calls.lock().unwrap().is_empty(), "Hermes was asked anyway");
}
