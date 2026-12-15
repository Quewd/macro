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
    assert_eq!(
        should[0]["bool"]["filter"][1]["term"]["owner_id"],
        "macro|a@x.com"
    );
    assert_eq!(
        should[1]["bool"]["filter"][0]["term"]["entity_kind"],
        "quewd_file"
    );
    assert_eq!(
        should[2]["bool"]["filter"][0]["term"]["entity_kind"],
        "document"
    );
    assert_eq!(
        should[2]["bool"]["filter"][1]["terms"]["document_id"][0],
        "d1"
    );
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
    // The caller's own documents and their own imported files; nothing shared.
    assert_eq!(should.len(), 2);
}

#[tokio::test]
async fn shared_ids_past_the_cap_are_refused_not_shortened() {
    // Never reaches the network: the refusal comes before the request.
    let client =
        OpensearchClient::new("http://127.0.0.1:9".into(), "u".into(), "p".into()).unwrap();
    let ids: Vec<String> = (0..MAX_SHARED_DOCUMENT_IDS + 1)
        .map(|i| format!("d{i}"))
        .collect();
    let error = client.search_media_segments(&query(ids)).await.unwrap_err();
    assert!(error.to_string().contains("more than the"), "{error}");
    // And the body builder keeps every id it is given.
    let ids: Vec<String> = (0..MAX_SHARED_DOCUMENT_IDS)
        .map(|i| format!("d{i}"))
        .collect();
    let body = knn_query_body(&query(ids));
    let sent = body["query"]["knn"]["embedding"]["filter"]["bool"]["filter"][1]["bool"]["should"]
        [2]["bool"]["filter"][1]["terms"]["document_id"]
        .as_array()
        .unwrap()
        .len();
    assert_eq!(sent, MAX_SHARED_DOCUMENT_IDS);
}

#[test]
fn hit_similarity_is_cosine_not_the_shifted_score() {
    let body = serde_json::json!({ "hits": { "hits": [
        { "_score": 1.0, "_source": { "document_id": "d", "entity_kind": "document", "owner_id": "o", "segment_start_ms": 2000, "segment_end_ms": 4000 } },
        { "_score": 0.5, "_source": { "document_id": "e", "entity_kind": "quewd_file", "owner_id": "o", "segment_start_ms": 0, "segment_end_ms": 0 } },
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
// SEARCH_TEST_OPENSEARCH_URL=http://127.0.0.1:19200 cargo test -p opensearch_client --lib media

/// The throwaway OpenSearch (with the k-NN plugin) the live tests run on.
/// Without `SEARCH_TEST_OPENSEARCH_URL` they say so and skip; with
/// `REQUIRE_LIVE_OPENSEARCH=1` (CI, proof runs) a missing one fails them.
fn live_client() -> Option<OpensearchClient> {
    let Ok(url) = std::env::var("SEARCH_TEST_OPENSEARCH_URL") else {
        assert!(
            std::env::var("REQUIRE_LIVE_OPENSEARCH").is_err(),
            "REQUIRE_LIVE_OPENSEARCH is set but SEARCH_TEST_OPENSEARCH_URL is not"
        );
        eprintln!("SKIPPED live OpenSearch test: SEARCH_TEST_OPENSEARCH_URL is not set");
        return None;
    };
    Some(OpensearchClient::new(url, "admin".into(), "admin".into()).unwrap())
}

fn seg(doc: &str, owner: &str, start: u64, v: [f32; 2]) -> MediaSegmentDoc {
    let n = (v[0] * v[0] + v[1] * v[1]).sqrt();
    MediaSegmentDoc {
        id: format!("{doc}:m:h:{start}"),
        document_id: doc.into(),
        entity_kind: MediaKind::Document,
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

/// An imported quewd.com file is visible to the owner it was filed under and
/// to nobody else, even when it is the best match and even when its id is
/// among the caller's shared document ids.
#[tokio::test]
async fn imported_file_is_only_for_its_owner() {
    let Some(client) = live_client() else { return };
    let index = format!("media-test-{}", uuid::Uuid::new_v4());
    client.create_media_index(&index, 2).await.unwrap();

    let mut a_file = seg("cmlegacyfileA", "macro|a@x.com", 4000, [1.0, 0.0]);
    a_file.entity_kind = MediaKind::QuewdFile;
    let mut b_file = seg("cmlegacyfileB", "macro|b@x.com", 0, [1.0, 0.6]);
    b_file.entity_kind = MediaKind::QuewdFile;
    client
        .bulk_upsert_media_segments(&index, &[a_file, b_file])
        .await
        .unwrap();
    refresh(&client, &index).await;

    let ask = |user: &str, shared: Vec<String>| MediaKnnQuery {
        index: index.clone(),
        model_id: "m".into(),
        vector: vec![1.0, 0.0],
        k: 5,
        access: MediaAccess {
            owner_id: user.into(),
            shared_document_ids: shared,
        },
    };
    // B asks; A's file is the nearest of all but is not B's. B even lists its id as shared.
    let b = client
        .search_media_segments(&ask("macro|b@x.com", vec!["cmlegacyfileA".into()]))
        .await
        .unwrap();
    println!("B sees: {b:#?}");
    let ids: Vec<&str> = b.iter().map(|h| h.document_id.as_str()).collect();
    assert_eq!(
        ids,
        vec!["cmlegacyfileB"],
        "B must get only B's file: {b:?}"
    );
    assert_eq!(b[0].kind, MediaKind::QuewdFile);

    let a = client
        .search_media_segments(&ask("macro|a@x.com", vec![]))
        .await
        .unwrap();
    assert_eq!(a.len(), 1);
    assert_eq!(
        (a[0].document_id.as_str(), a[0].segment_start_ms),
        ("cmlegacyfileA", 4000)
    );

    let nobody = client
        .search_media_segments(&ask("macro|c@x.com", vec![]))
        .await
        .unwrap();
    assert!(nobody.is_empty(), "{nobody:?}");

    client
        .inner
        .indices()
        .delete(opensearch::indices::IndicesDeleteParts::Index(&[&index]))
        .send()
        .await
        .unwrap();
}

#[test]
fn the_mapping_we_create_passes_our_own_check_and_wrong_ones_do_not() {
    let body = media_index_body(512);
    check_media_mapping(&body["mappings"], 512).unwrap();
    assert!(
        check_media_mapping(&body["mappings"], 768)
            .unwrap_err()
            .contains("dimension")
    );
    let mut loose = body["mappings"].clone();
    loose["dynamic"] = "true".into();
    assert!(check_media_mapping(&loose, 512).is_err());
    let mut wrong_engine = body["mappings"].clone();
    wrong_engine["properties"]["embedding"]["method"]["engine"] = "nmslib".into();
    assert!(check_media_mapping(&wrong_engine, 512).is_err());
    let mut no_kind = body["mappings"].clone();
    no_kind["properties"]
        .as_object_mut()
        .unwrap()
        .remove("entity_kind");
    assert!(check_media_mapping(&no_kind, 512).is_err());
}

/// The mapping OpenSearch reports back for the index we create is accepted.
#[tokio::test]
async fn a_created_index_verifies_and_a_wrong_dimension_does_not() {
    let Some(client) = live_client() else { return };
    let index = format!("media-test-{}", uuid::Uuid::new_v4());
    client.create_media_index(&index, 4).await.unwrap();
    client.verify_media_index(&index, 4).await.unwrap();
    assert!(client.verify_media_index(&index, 8).await.is_err());
    client
        .inner
        .indices()
        .delete(opensearch::indices::IndicesDeleteParts::Index(&[&index]))
        .send()
        .await
        .unwrap();
}

#[tokio::test]
async fn files_can_be_listed_in_pages_and_removed_one_by_one() {
    let Some(client) = live_client() else { return };
    let index = format!("media-test-{}", uuid::Uuid::new_v4());
    client.create_media_index(&index, 2).await.unwrap();
    let mut docs = vec![];
    for n in 0..5 {
        let mut d = seg(&format!("f{n}"), "macro|a@x.com", 2000, [1.0, 0.0]);
        d.entity_kind = MediaKind::QuewdFile;
        docs.push(d);
        docs.push(seg(&format!("f{n}"), "macro|a@x.com", 4000, [1.0, 0.0]));
    }
    client
        .bulk_upsert_media_segments(&index, &docs)
        .await
        .unwrap();
    refresh(&client, &index).await;

    let mut seen = vec![];
    let mut after = None;
    loop {
        let (rows, next) = client.list_media_files(&index, after, 3).await.unwrap();
        seen.extend(rows);
        match next {
            Some(n) => after = Some(n),
            None => break,
        }
    }
    // 5 imported files and 5 same-named documents: ten distinct files.
    assert_eq!(seen.len(), 10, "{seen:?}");

    client
        .delete_media_segments_of_file(&index, MediaKind::QuewdFile, "f0", "macro|a@x.com")
        .await
        .unwrap();
    refresh(&client, &index).await;
    let (rows, _) = client.list_media_files(&index, None, 50).await.unwrap();
    assert_eq!(rows.len(), 9);
    assert!(rows.contains(&(MediaKind::Document, "f0".into(), "macro|a@x.com".into())));
    assert!(!rows.contains(&(MediaKind::QuewdFile, "f0".into(), "macro|a@x.com".into())));
}
