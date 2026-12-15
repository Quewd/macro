use std::sync::Mutex;

use async_trait::async_trait;
use opensearch_client::media::{MediaKind, MediaKnnQuery, MediaSegmentHit};
use search_service::media_search::*;
use std::collections::HashSet;

fn config() -> MediaSearchConfig {
    MediaSearchConfig {
        index: "media".into(),
        model_id: "m".into(),
        dim: 2,
        min_similarity: f32::NEG_INFINITY,
    }
}

struct Encoder(Result<EncodedQuery, String>);
#[async_trait]
impl QueryEncoder for Encoder {
    async fn encode(&self, _: &str) -> Result<EncodedQuery, MediaSearchError> {
        self.0.clone().map_err(MediaSearchError::Encoder)
    }
}

fn ok_encoder() -> Encoder {
    Encoder(Ok(EncodedQuery {
        model_id: "m".into(),
        vector: vec![1.0, 0.0],
    }))
}

/// An index that records the query it was asked and answers what it was told.
struct Index {
    seen: Mutex<Vec<MediaKnnQuery>>,
    answer: Vec<MediaSegmentHit>,
}
#[async_trait]
impl MediaIndex for Index {
    async fn nearest(&self, q: MediaKnnQuery) -> Result<Vec<MediaSegmentHit>, MediaSearchError> {
        self.seen.lock().unwrap().push(q);
        Ok(self.answer.clone())
    }
}

struct Access {
    shared: Vec<String>,
    visible: Vec<&'static str>,
}
#[async_trait]
impl MediaAccessSource for Access {
    async fn shared_document_ids(&self, _: &str) -> Result<Vec<String>, MediaSearchError> {
        Ok(self.shared.clone())
    }
    async fn visible_now(
        &self,
        _: &str,
        ids: &[(MediaKind, String)],
    ) -> Result<HashSet<(MediaKind, String)>, MediaSearchError> {
        Ok(ids
            .iter()
            .filter(|(_, i)| self.visible.contains(&i.as_str()))
            .cloned()
            .collect())
    }
}

fn hit(doc: &str, start: u64, sim: f32) -> MediaSegmentHit {
    MediaSegmentHit {
        document_id: doc.into(),
        kind: MediaKind::Document,
        owner_id: "o".into(),
        segment_start_ms: start,
        segment_end_ms: if start == 0 { 0 } else { start + 2000 },
        similarity: sim,
    }
}

fn service(
    answer: Vec<MediaSegmentHit>,
    visible: Vec<&'static str>,
) -> MediaSearchService<Encoder, Index, Access> {
    MediaSearchService {
        config: config(),
        encoder: ok_encoder(),
        index: Index {
            seen: Mutex::new(vec![]),
            answer,
        },
        access: Access {
            shared: vec!["s1".into()],
            visible,
        },
    }
}

#[tokio::test]
async fn the_index_is_asked_with_the_callers_access_inside_the_query() {
    let s = service(vec![], vec![]);
    s.search("macro|a@x.com", "red car", 10).await.unwrap();
    let seen = s.index.seen.lock().unwrap();
    assert_eq!(seen[0].access.owner_id, "macro|a@x.com");
    assert_eq!(seen[0].access.shared_document_ids, vec!["s1"]);
    assert_eq!(seen[0].model_id, "m");
    assert_eq!(seen[0].k, 80);
}

#[tokio::test]
async fn a_hit_the_database_no_longer_allows_is_dropped() {
    // The index still holds a segment of a trashed or unshared document.
    let s = service(
        vec![hit("gone", 2000, 0.9), hit("kept", 0, 0.5)],
        vec!["kept"],
    );
    let found = s.search("u", "red car", 10).await.unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].document_id, "kept");
}

#[tokio::test]
async fn segments_group_under_their_document_with_times_best_first() {
    let s = service(
        vec![
            hit("v", 2000, 0.6),
            hit("img", 0, 0.79),
            hit("v", 8000, 0.8),
            hit("v", 4000, 0.4),
            hit("v", 6000, 0.5),
        ],
        vec!["v", "img"],
    );
    let found = s.search("u", "red car", 10).await.unwrap();
    assert_eq!(found[0].document_id, "v");
    let times: Vec<u64> = found[0].segments.iter().map(|m| m.start_ms).collect();
    assert_eq!(times, vec![8000, 2000, 6000]);
    assert_eq!(found[1].document_id, "img");
    assert_eq!(found[1].segments[0].start_ms, 0);
}

#[tokio::test]
async fn limit_caps_documents() {
    let s = service(
        vec![hit("a", 0, 0.9), hit("b", 0, 0.89), hit("c", 0, 0.88)],
        vec!["a", "b", "c"],
    );
    assert_eq!(s.search("u", "red car", 2).await.unwrap().len(), 2);
}

#[tokio::test]
async fn min_similarity_drops_weak_matches() {
    let mut s = service(vec![hit("a", 0, 0.9), hit("b", 0, 0.1)], vec!["a", "b"]);
    s.config.min_similarity = 0.2;
    let found = s.search("u", "red car", 10).await.unwrap();
    assert_eq!(found.len(), 1);
}

#[tokio::test]
async fn weak_matches_far_below_the_best_are_dropped() {
    let s = service(
        vec![hit("a", 0, 0.30), hit("b", 0, 0.29), hit("c", 0, 0.25)],
        vec!["a", "b", "c"],
    );
    let found = s.search("u", "red car", 10).await.unwrap();
    let ids: Vec<&str> = found.iter().map(|m| m.document_id.as_str()).collect();
    assert_eq!(ids, vec!["a", "b"]);
}

#[tokio::test]
async fn an_encoder_for_another_model_or_size_fails_closed() {
    for bad in [
        EncodedQuery {
            model_id: "other".into(),
            vector: vec![1.0, 0.0],
        },
        EncodedQuery {
            model_id: "m".into(),
            vector: vec![1.0],
        },
        EncodedQuery {
            model_id: "m".into(),
            vector: vec![3.0, 4.0],
        },
        EncodedQuery {
            model_id: "m".into(),
            vector: vec![f32::NAN, 1.0],
        },
    ] {
        let mut s = service(vec![hit("a", 0, 0.9)], vec!["a"]);
        s.encoder = Encoder(Ok(bad));
        assert!(matches!(
            s.search("u", "red car", 10).await,
            Err(MediaSearchError::Encoder(_))
        ));
        assert!(s.index.seen.lock().unwrap().is_empty());
    }
}

#[tokio::test]
async fn short_or_huge_queries_are_refused_before_encoding() {
    let s = service(vec![], vec![]);
    assert!(matches!(
        s.search("u", " a ", 10).await,
        Err(MediaSearchError::QueryTooShort)
    ));
    assert!(matches!(
        s.search("u", &"x".repeat(MAX_QUERY_CHARS + 1), 10).await,
        Err(MediaSearchError::QueryTooShort)
    ));
}

// ---- presenting -------------------------------------------------------------

mod present {
    use super::*;
    use models_search::unified::UnifiedSearchResponseItem;
    use search_service::media_search::present::*;
    use std::collections::HashMap;

    const DOC: &str = "11111111-1111-1111-1111-111111111111";
    const OTHER: &str = "22222222-2222-2222-2222-222222222222";

    fn info(deleted: bool) -> quewd_db_client::document::get_document_history::DocumentHistoryInfo {
        quewd_db_client::document::get_document_history::DocumentHistoryInfo {
            item_id: DOC.into(),
            owner: "macro|a@x.com".into(),
            file_type: Some("mp4".into()),
            file_name: "beach.mp4".into(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            deleted_at: deleted.then(chrono::Utc::now),
            ..Default::default()
        }
    }

    fn found(id: &str) -> MediaDocumentMatch {
        MediaDocumentMatch {
            document_id: id.into(),
            kind: MediaKind::Document,
            similarity: 0.8,
            segments: vec![MediaSegmentMatch {
                start_ms: 12000,
                end_ms: 14000,
                similarity: 0.8,
            }],
        }
    }

    #[test]
    fn a_match_becomes_a_document_result_carrying_its_time() {
        let docs = HashMap::from([(DOC.to_string(), info(false))]);
        let items = media_document_items(vec![found(DOC)], &docs);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].extra.document_name, "beach.mp4");
        let r = &items[0].extra.document_search_results[0];
        assert_eq!(
            (r.media_start_ms, r.media_end_ms),
            (Some(12000), Some(14000))
        );
    }

    #[test]
    fn trashed_unknown_and_non_uuid_documents_are_left_out() {
        let docs = HashMap::from([
            (DOC.to_string(), info(true)),
            ("not-a-uuid".to_string(), info(false)),
        ]);
        let items =
            media_document_items(vec![found(DOC), found(OTHER), found("not-a-uuid")], &docs);
        assert!(items.is_empty());
    }

    #[test]
    fn merging_adds_times_to_a_document_already_listed_and_appends_new_ones() {
        let docs = HashMap::from([(DOC.to_string(), info(false))]);
        let mut results: Vec<UnifiedSearchResponseItem> =
            media_document_items(vec![found(DOC)], &docs)
                .into_iter()
                .map(UnifiedSearchResponseItem::Document)
                .collect();
        let again = media_document_items(vec![found(DOC)], &docs);
        merge_media_into_results(&mut results, again);
        assert_eq!(results.len(), 1);
        match &results[0] {
            UnifiedSearchResponseItem::Document(d) => {
                assert_eq!(d.extra.document_search_results.len(), 2)
            }
            _ => panic!("not a document"),
        }
        let mut other = info(false);
        other.item_id = OTHER.into();
        let docs2 = HashMap::from([(OTHER.to_string(), other)]);
        merge_media_into_results(
            &mut results,
            media_document_items(vec![found(OTHER)], &docs2),
        );
        assert_eq!(results.len(), 2);
    }

    #[test]
    fn only_plain_words_go_to_media_search() {
        assert!(is_plain_words("red car on a beach"));
        for q in ["type:pdf cat", "from:me", "-draft cat", "\"red car\"", "  "] {
            assert!(!is_plain_words(q), "{q}");
        }
    }
}

// ---- importing --------------------------------------------------------------

mod import {
    use super::*;
    use embedding::entity::MediaModel;
    use opensearch_client::media::MediaSegmentDoc;
    use search_service::media_import::*;
    use std::collections::HashMap;

    struct Owners(HashMap<String, String>);
    #[async_trait]
    impl DocumentOwners for Owners {
        async fn owners(
            &self,
            ids: &[String],
        ) -> anyhow::Result<HashMap<String, (MediaKind, String)>> {
            Ok(ids
                .iter()
                .filter_map(|i| {
                    self.0
                        .get(i)
                        .map(|o| (i.clone(), (MediaKind::Document, o.clone())))
                })
                .collect())
        }
    }

    #[derive(Default)]
    struct Sink(Mutex<Vec<MediaSegmentDoc>>);
    #[async_trait]
    impl SegmentSink for Sink {
        async fn write(&self, docs: Vec<MediaSegmentDoc>) -> anyhow::Result<()> {
            self.0.lock().unwrap().extend(docs);
            Ok(())
        }
        async fn prune_other_versions(&self, _: &str, _: &str, _: &str) -> anyhow::Result<()> {
            Ok(())
        }
    }

    fn model() -> MediaModel {
        MediaModel {
            model_id: "m".into(),
            dim: 2,
        }
    }

    fn line(doc: &str, start: u64, end: u64, v: &str) -> String {
        format!(
            r#"{{"document_id":"{doc}","content_hash":"h","model_id":"m","segment_start_ms":{start},"segment_end_ms":{end},"embedding":{v}}}"#
        )
    }

    #[tokio::test]
    async fn imports_good_lines_with_the_owner_and_refuses_the_rest() {
        let input = [
            line("d1", 2000, 4000, "[0.6,0.8]"),
            line("d1", 0, 0, "[1.0,0.0]"),
            line("d1", 2000, 4000, "[3.0,4.0]"), // not normalised
            line("gone", 0, 0, "[1.0,0.0]"),     // document trashed or deleted
            "not json".to_string(),
            String::new(),
        ]
        .join("\n");
        let owners = Owners(HashMap::from([(
            "d1".to_string(),
            "macro|a@x.com".to_string(),
        )]));
        let sink = Sink::default();
        let summary = import_jsonl(input.as_bytes(), &model(), &owners, &sink, false)
            .await
            .unwrap();
        assert_eq!(
            (
                summary.read,
                summary.written,
                summary.rejected,
                summary.unknown_document
            ),
            (5, 2, 2, 1)
        );
        assert_eq!(summary.first_rejections[0].0, 3);
        let written = sink.0.lock().unwrap();
        assert_eq!(written[0].owner_id, "macro|a@x.com");
        assert_eq!(written[0].id, "d1:m:h:2000");
    }

    #[tokio::test]
    async fn a_dry_run_writes_nothing_and_a_rerun_uses_the_same_ids() {
        let input = line("d1", 2000, 4000, "[0.6,0.8]");
        let owners = Owners(HashMap::from([("d1".to_string(), "o".to_string())]));
        let sink = Sink::default();
        let dry = import_jsonl(input.as_bytes(), &model(), &owners, &sink, true)
            .await
            .unwrap();
        assert_eq!(dry.written, 1);
        assert!(sink.0.lock().unwrap().is_empty());
        import_jsonl(input.as_bytes(), &model(), &owners, &sink, false)
            .await
            .unwrap();
        import_jsonl(input.as_bytes(), &model(), &owners, &sink, false)
            .await
            .unwrap();
        let ids: Vec<String> = sink
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|d| d.id.clone())
            .collect();
        assert_eq!(ids[0], ids[1]);
    }
}

#[test]
fn media_search_is_off_when_nothing_is_configured() {
    // The test environment sets none of MEDIA_*: the feature is off, which
    // is what keeps every existing search route unchanged.
    for name in [
        "MEDIA_SEARCH_INDEX",
        "MEDIA_MODEL_ID",
        "MEDIA_EMBEDDING_DIM",
        "MEDIA_QUERY_ENCODER_URL",
    ] {
        #[allow(clippy::disallowed_methods)]
        let unset = std::env::var(name).is_err();
        assert!(unset, "{name} must be unset for this test");
    }
    assert!(MediaSearchConfig::from_env().is_none());
    assert!(search_service::media_search_adapters::HttpQueryEncoder::from_env("m").is_none());
}

mod quewd_files {
    use super::*;

    /// An imported file shares its id with nothing in the document world; a
    /// user who is not its owner must never see it, even as the best match.
    #[tokio::test]
    async fn a_file_the_database_does_not_show_to_this_user_is_dropped() {
        let mut theirs = hit("cmlegacyA", 4000, 0.99);
        theirs.kind = MediaKind::QuewdFile;
        let mut mine = hit("cmlegacyB", 2000, 0.5);
        mine.kind = MediaKind::QuewdFile;
        // The index (wrongly or stale) returned A's file; the database only
        // knows B's link for this user.
        let s = service(vec![theirs, mine], vec!["cmlegacyB"]);
        let found = s.search("user-b", "red car", 10).await.unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].document_id, "cmlegacyB");
        assert_eq!(found[0].kind, MediaKind::QuewdFile);
    }

    /// A document id and a legacy id are different kinds: a "visible"
    /// document must not make a same-named imported file visible.
    #[tokio::test]
    async fn kinds_do_not_open_each_other() {
        struct OnlyDocs;
        #[async_trait]
        impl MediaAccessSource for OnlyDocs {
            async fn shared_document_ids(&self, _: &str) -> Result<Vec<String>, MediaSearchError> {
                Ok(vec![])
            }
            async fn visible_now(
                &self,
                _: &str,
                ids: &[(MediaKind, String)],
            ) -> Result<HashSet<(MediaKind, String)>, MediaSearchError> {
                Ok(ids
                    .iter()
                    .filter(|(k, _)| *k == MediaKind::Document)
                    .cloned()
                    .collect())
            }
        }
        let mut file = hit("same-id", 0, 0.9);
        file.kind = MediaKind::QuewdFile;
        let s = MediaSearchService {
            config: config(),
            encoder: ok_encoder(),
            index: Index {
                seen: Mutex::new(vec![]),
                answer: vec![file, hit("same-id", 0, 0.8)],
            },
            access: OnlyDocs,
        };
        let found = s.search("u", "red car", 10).await.unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, MediaKind::Document);
    }
}

mod reconcile_files {
    use super::*;
    use search_service::media_import::*;
    use std::collections::HashMap;

    struct Listed(Vec<(MediaKind, String, String)>);
    #[async_trait]
    impl IndexedFiles for Listed {
        async fn page(
            &self,
            _: Option<serde_json::Value>,
        ) -> anyhow::Result<(Vec<(MediaKind, String, String)>, Option<serde_json::Value>)> {
            Ok((self.0.clone(), None))
        }
    }
    struct Known(HashMap<String, (MediaKind, String)>);
    #[async_trait]
    impl DocumentOwners for Known {
        async fn owners(
            &self,
            ids: &[String],
        ) -> anyhow::Result<HashMap<String, (MediaKind, String)>> {
            Ok(ids
                .iter()
                .filter_map(|i| self.0.get(i).map(|v| (i.clone(), v.clone())))
                .collect())
        }
    }
    #[derive(Default)]
    struct Removed(Mutex<Vec<(MediaKind, String, String)>>);
    #[async_trait]
    impl SegmentRemover for Removed {
        async fn remove_file(&self, k: MediaKind, id: &str, owner: &str) -> anyhow::Result<()> {
            self.0.lock().unwrap().push((k, id.into(), owner.into()));
            Ok(())
        }
    }

    fn listed() -> Listed {
        let f = |k, id: &str, o: &str| (k, id.to_owned(), o.to_owned());
        Listed(vec![
            f(MediaKind::QuewdFile, "kept", "ann"),
            f(MediaKind::QuewdFile, "unlinked", "ann"),
            f(MediaKind::Document, "moved", "ann"),
            f(MediaKind::Document, "trashed", "bob"),
        ])
    }
    fn known() -> Known {
        Known(HashMap::from([
            ("kept".into(), (MediaKind::QuewdFile, "ann".into())),
            ("moved".into(), (MediaKind::Document, "bob".into())),
        ]))
    }

    #[tokio::test]
    async fn gone_unlinked_trashed_and_moved_files_lose_their_segments() {
        let removed = Removed::default();
        let summary = reconcile(&listed(), &known(), &removed, false)
            .await
            .unwrap();
        assert_eq!(summary.checked, 4);
        let got = removed.0.lock().unwrap().clone();
        assert_eq!(got.len(), 3);
        assert!(!got.iter().any(|(_, id, _)| id == "kept"));
        assert_eq!(got, summary.removed);
    }

    #[tokio::test]
    async fn a_dry_run_only_reports() {
        let removed = Removed::default();
        let summary = reconcile(&listed(), &known(), &removed, true)
            .await
            .unwrap();
        assert_eq!(summary.removed.len(), 3);
        assert!(removed.0.lock().unwrap().is_empty());
    }
}
