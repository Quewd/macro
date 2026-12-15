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
    assert_eq!(
        body["mappings"]["properties"]["embedding"]["dimension"],
        512
    );
    assert_eq!(body["settings"]["index"]["knn"], true);
}

// ---- live OpenSearch (needs the k-NN plugin) -------------------------------
// SEARCH_TEST_OPENSEARCH_URL=http://127.0.0.1:19200 cargo test -p opensearch_client --lib media -- --ignored

fn live_client() -> Option<OpensearchClient> {
    let url = std::env::var("SEARCH_TEST_OPENSEARCH_URL").ok()?;
    Some(OpensearchClient::new(url, "admin".into(), "admin".into()).unwrap())
}

fn seg(doc: &str, owner: &str, start: u64, v: [f32; 2]) -> MediaSegmentDoc {
    let n = (v[0] * v[0] + v[1] * v[1]).sqrt();
    MediaSegmentDoc {
        id: format!("{doc}:m:h:{start}"),
        document_id: doc.into(),
        owner_id: owner.into(),
        model_id: "m".into(),
        content_hash: "h".into(),
        segment_start_ms: start,
        segment_end_ms: if start == 0 { 0 } else { start + 2000 },
        embedding: vec![v[0] / n, v[1] / n],
    }
}

async fn refresh(client: &OpensearchClient, index: &str) {
    client
        .inner
        .indices()
        .refresh(opensearch::indices::IndicesRefreshParts::Index(&[index]))
        .send()
        .await
        .unwrap();
}

/// Private media that is nearer the query than everything the caller may see
/// must neither appear nor take the caller's places.
#[tokio::test]
#[ignore = "needs SEARCH_TEST_OPENSEARCH_URL with the k-NN plugin"]
async fn private_matches_never_leak_or_crowd_out_allowed_ones() {
    let Some(client) = live_client() else { return };
    let index = format!("media-test-{}", uuid::Uuid::new_v4());
    client.create_media_index(&index, 2).await.unwrap();

    let mut docs = vec![];
    // B owns 40 segments identical to the query: nearest of all.
    for i in 0..40 {
        docs.push(seg(&format!("b{i}"), "macro|b@x.com", 2000, [1.0, 0.0]));
    }
    // A owns three, further away; one video segment carries a time.
    docs.push(seg("a1", "macro|a@x.com", 6000, [1.0, 0.2]));
    docs.push(seg("a2", "macro|a@x.com", 0, [1.0, 0.5]));
    docs.push(seg("a3", "macro|a@x.com", 0, [1.0, 1.0]));
    // B's document shared with A.
    docs.push(seg("shared", "macro|b@x.com", 4000, [1.0, 0.1]));
    client
        .bulk_upsert_media_segments(&index, &docs)
        .await
        .unwrap();
    refresh(&client, &index).await;

    let hits = client
        .search_media_segments(&MediaKnnQuery {
            index: index.clone(),
            model_id: "m".into(),
            vector: vec![1.0, 0.0],
            k: 5,
            access: MediaAccess {
                owner_id: "macro|a@x.com".into(),
                shared_document_ids: vec!["shared".into()],
            },
        })
        .await
        .unwrap();

    println!("query [1,0] as A (k=5): {hits:#?}");
    let ids: Vec<&str> = hits.iter().map(|h| h.document_id.as_str()).collect();
    assert_eq!(ids, vec!["shared", "a1", "a2", "a3"], "hits: {hits:?}");
    assert_eq!(hits[1].segment_start_ms, 6000);
    assert!(hits[0].similarity > hits[3].similarity);

    // A caller who owns nothing and is shared nothing finds nothing.
    let none = client
        .search_media_segments(&MediaKnnQuery {
            index: index.clone(),
            model_id: "m".into(),
            vector: vec![1.0, 0.0],
            k: 5,
            access: MediaAccess {
                owner_id: "macro|nobody@x.com".into(),
                shared_document_ids: vec![],
            },
        })
        .await
        .unwrap();
    assert!(none.is_empty(), "leaked: {none:?}");

    // Sharing is checked at query time: drop the share and it is gone.
    let unshared = client
        .search_media_segments(&MediaKnnQuery {
            index: index.clone(),
            model_id: "m".into(),
            vector: vec![1.0, 0.0],
            k: 5,
            access: MediaAccess {
                owner_id: "macro|a@x.com".into(),
                shared_document_ids: vec![],
            },
        })
        .await
        .unwrap();
    assert!(unshared.iter().all(|h| h.document_id != "shared"));

    // Writing the same segment again replaces it.
    client
        .bulk_upsert_media_segments(&index, &docs[..3])
        .await
        .unwrap();
    refresh(&client, &index).await;
    let count = client
        .search_media_segments(&MediaKnnQuery {
            index: index.clone(),
            model_id: "m".into(),
            vector: vec![1.0, 0.0],
            k: 50,
            access: MediaAccess {
                owner_id: "macro|b@x.com".into(),
                shared_document_ids: vec![],
            },
        })
        .await
        .unwrap()
        .len();
    assert_eq!(count, 41, "re-import must not duplicate");

    client
        .inner
        .indices()
        .delete(opensearch::indices::IndicesDeleteParts::Index(&[&index]))
        .send()
        .await
        .unwrap();
}

/// A changed file leaves no stale segments behind.
#[tokio::test]
#[ignore = "needs SEARCH_TEST_OPENSEARCH_URL with the k-NN plugin"]
async fn pruning_removes_segments_of_other_content_only() {
    let Some(client) = live_client() else { return };
    let index = format!("media-test-{}", uuid::Uuid::new_v4());
    assert!(!client.media_index_exists(&index).await.unwrap());
    client.create_media_index(&index, 2).await.unwrap();
    assert!(client.media_index_exists(&index).await.unwrap());

    let old = seg("d", "macro|a@x.com", 2000, [1.0, 0.0]);
    let mut fresh = seg("d", "macro|a@x.com", 2000, [0.0, 1.0]);
    fresh.content_hash = "h2".into();
    fresh.id = "d:m:h2:2000".into();
    client
        .bulk_upsert_media_segments(&index, &[old, fresh])
        .await
        .unwrap();
    refresh(&client, &index).await;
    client
        .delete_stale_media_segments(&index, "d", "m", "h2")
        .await
        .unwrap();
    refresh(&client, &index).await;

    let hits = client
        .search_media_segments(&MediaKnnQuery {
            index: index.clone(),
            model_id: "m".into(),
            vector: vec![1.0, 0.0],
            k: 10,
            access: MediaAccess {
                owner_id: "macro|a@x.com".into(),
                shared_document_ids: vec![],
            },
        })
        .await
        .unwrap();
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert!(
        hits[0].similarity.abs() < 1e-3,
        "kept the new vector: {hits:?}"
    );

    client
        .inner
        .indices()
        .delete(opensearch::indices::IndicesDeleteParts::Index(&[&index]))
        .send()
        .await
        .unwrap();
}
