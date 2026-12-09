use std::sync::{Arc, Mutex as StdMutex};

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use super::*;

const KEY: &str = "agent:main:photon:dm:any;-;+15550000000";

/// A fake `hermes mcp-serve` on a pipe that records every tool it is asked
/// to call.
fn fake_hermes(calls: Arc<StdMutex<Vec<String>>>) -> Hermes {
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
                        calls.lock().unwrap().push(name.clone());
                        let body = match name.as_str() {
                            "conversations_list" => json!({"conversations": [
                                {"session_key": KEY, "platform": "photon", "display_name": "any;-;+15550000000", "user_name": "+15550000000", "updated_at": "2026-12-08T07:11:46"},
                                {"session_key": "agent:main:local:dm:x", "platform": "tui", "display_name": ""}
                            ]}),
                            "messages_read" => json!({"messages": [
                                {"role": "user", "content": "hi", "timestamp": "2026-12-08T07:10:00"},
                                {"role": "assistant", "content": "key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ", "timestamp": "2026-12-08T07:11:00"}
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
    assert_eq!(conversations.len(), 2);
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
async fn the_bridge_never_sends_a_message() {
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
