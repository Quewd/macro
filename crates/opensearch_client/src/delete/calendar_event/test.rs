use crate::test_support::{Reply, serve_script};

const REFRESHED: &str = r#"{"_shards":{"total":1,"successful":1,"failed":0}}"#;

#[tokio::test]
async fn disconnecting_an_inbox_deletes_the_calendar_events_that_came_from_it() {
    let (url, server) = serve_script(vec![
        Reply::Respond("200 OK", REFRESHED),
        Reply::Respond("200 OK", r#"{"deleted":3,"timed_out":false,"failures":[]}"#),
    ]);
    let client = crate::OpensearchClient::new(url, String::new(), String::new()).unwrap();

    let deleted = tokio::time::timeout(
        std::time::Duration::from_secs(10),
        client.delete_calendar_events_by_link_id("inbox"),
    )
    .await
    .unwrap();

    deleted.unwrap();
    for _ in 0..40 {
        if server.is_finished() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert!(server.is_finished(), "no delete was sent to the index");
    let requests = server.join().unwrap();
    assert!(
        requests[1]
            .0
            .starts_with("POST /calendar_events/_delete_by_query?refresh=true"),
        "{}",
        requests[1].0
    );
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&requests[1].1).unwrap(),
        serde_json::json!({ "query": { "term": { "source_link_id": "inbox" } } })
    );
}

#[tokio::test]
async fn a_calendar_delete_that_left_documents_behind_fails() {
    let (url, _server) = serve_script(vec![
        Reply::Respond("200 OK", REFRESHED),
        Reply::Respond(
            "200 OK",
            r#"{"deleted":1,"timed_out":false,"failures":[{"cause":{"type":"es_rejected_execution_exception"},"status":429}]}"#,
        ),
    ]);
    let client = crate::OpensearchClient::new(url, String::new(), String::new()).unwrap();

    assert!(
        client
            .delete_calendar_events_by_link_id("inbox")
            .await
            .is_err()
    );
}
