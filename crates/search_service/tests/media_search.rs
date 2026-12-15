use std::sync::Mutex;

use async_trait::async_trait;
use opensearch_client::media::{MediaKnnQuery, MediaSegmentHit};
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
        ids: &[String],
    ) -> Result<HashSet<String>, MediaSearchError> {
        Ok(ids
            .iter()
            .filter(|i| self.visible.contains(&i.as_str()))
            .cloned()
            .collect())
    }
}

fn hit(doc: &str, start: u64, sim: f32) -> MediaSegmentHit {
    MediaSegmentHit {
        document_id: doc.into(),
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
    let s = service(vec![hit("gone", 2000, 0.9), hit("kept", 0, 0.5)], vec!["kept"]);
    let found = s.search("u", "red car", 10).await.unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].document_id, "kept");
}

#[tokio::test]
async fn segments_group_under_their_document_with_times_best_first() {
    let s = service(
        vec![
            hit("v", 2000, 0.6),
            hit("img", 0, 0.7),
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
        vec![hit("a", 0, 0.9), hit("b", 0, 0.8), hit("c", 0, 0.7)],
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
async fn an_encoder_for_another_model_or_size_fails_closed() {
    for bad in [
        EncodedQuery { model_id: "other".into(), vector: vec![1.0, 0.0] },
        EncodedQuery { model_id: "m".into(), vector: vec![1.0] },
        EncodedQuery { model_id: "m".into(), vector: vec![3.0, 4.0] },
        EncodedQuery { model_id: "m".into(), vector: vec![f32::NAN, 1.0] },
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
