use super::*;

fn query(shared: Vec<String>) -> MediaKnnQuery {
    MediaKnnQuery {
        index: "media".into(),
        model_id: "m".into(),
        vector: vec![1.0, 0.0],
        k: 5,
        access: MediaAccess {
            owner_id: "macro|a@x.com".into(),
            shared_document_ids: shared,
        },
    }
}

#[test]
fn access_filter_sits_inside_the_knn_clause() {
    let body = knn_query_body(&query(vec!["d1".into()]));
    let knn = &body["query"]["knn"]["embedding"];
    assert_eq!(knn["k"], 5);
    let filter = knn["filter"]["bool"]["filter"].as_array().unwrap();
    assert_eq!(filter[0]["term"]["model_id"], "m");
    let should = filter[1]["bool"]["should"].as_array().unwrap();
    assert_eq!(should[0]["term"]["owner_id"], "macro|a@x.com");
    assert_eq!(should[1]["terms"]["document_id"][0], "d1");
    // Nothing filters outside the knn clause.
    assert!(body.get("post_filter").is_none());
    assert!(body["query"].get("bool").is_none());
}

#[test]
fn caller_with_nothing_shared_sees_only_their_own() {
    let body = knn_query_body(&query(vec![]));
    let should = body["query"]["knn"]["embedding"]["filter"]["bool"]["filter"][1]["bool"]["should"]
        .as_array()
        .unwrap();
    assert_eq!(should.len(), 1);
    assert!(should[0].get("term").is_some());
}

#[test]
fn shared_ids_past_the_cap_are_dropped_not_sent() {
    let ids: Vec<String> = (0..MAX_SHARED_DOCUMENT_IDS + 10)
        .map(|i| format!("d{i}"))
        .collect();
    let body = knn_query_body(&query(ids));
    let sent = body["query"]["knn"]["embedding"]["filter"]["bool"]["filter"][1]["bool"]["should"]
        [1]["terms"]["document_id"]
        .as_array()
        .unwrap()
        .len();
    assert_eq!(sent, MAX_SHARED_DOCUMENT_IDS);
}

#[test]
fn hit_similarity_is_cosine_not_the_shifted_score() {
    let body = serde_json::json!({ "hits": { "hits": [
        { "_score": 1.0, "_source": { "document_id": "d", "owner_id": "o", "segment_start_ms": 2000, "segment_end_ms": 4000 } },
        { "_score": 0.5, "_source": { "document_id": "e", "owner_id": "o", "segment_start_ms": 0, "segment_end_ms": 0 } },
        { "_score": 0.9, "_source": { "owner_id": "o" } }
    ] } });
    let hits = parse_knn_hits(&body);
    assert_eq!(hits.len(), 2);
    assert!((hits[0].similarity - 1.0).abs() < 1e-6);
    assert!(hits[1].similarity.abs() < 1e-6);
    assert_eq!(hits[0].segment_start_ms, 2000);
}

#[test]
fn index_body_is_strict_and_sized_to_the_model() {
    let body = media_index_body(512);
    assert_eq!(body["mappings"]["dynamic"], "strict");
    assert_eq!(body["mappings"]["properties"]["embedding"]["dimension"], 512);
    assert_eq!(body["settings"]["index"]["knn"], true);
}
