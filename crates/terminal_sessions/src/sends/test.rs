use super::*;

fn caller() -> Caller {
    Caller {
        user_id: "macro|owner@example.com".to_owned(),
        organization_id: None,
    }
}

#[tokio::test]
async fn records_who_where_and_a_hash_never_the_text() {
    let dir = tempfile::tempdir().unwrap();
    let audit = Audit::new(dir.path().join("log/sends.jsonl"));
    audit
        .write(SendRecord::new(
            &caller(),
            Some("support-bot".to_owned()),
            "agent:main:photon:dm:x",
            Some("photon:x".to_owned()),
            "secret plan",
            "sent",
        ))
        .await;
    let records = audit.recent().await;
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].agent.as_deref(), Some("support-bot"));
    assert_eq!(records[0].target.as_deref(), Some("photon:x"));
    assert_eq!(records[0].text_sha256.len(), 64);
    let raw = std::fs::read_to_string(dir.path().join("log/sends.jsonl")).unwrap();
    assert!(!raw.contains("secret plan"));
}

#[tokio::test(start_paused = true)]
async fn at_most_ten_sends_a_minute() {
    let audit = Audit::new(PathBuf::from("/nonexistent/sends.jsonl"));
    for _ in 0..SEND_LIMIT_PER_WINDOW {
        assert!(audit.take_turn().await);
    }
    assert!(!audit.take_turn().await);
    tokio::time::advance(SEND_WINDOW).await;
    assert!(audit.take_turn().await);
}
