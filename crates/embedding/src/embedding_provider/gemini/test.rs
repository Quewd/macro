use std::borrow::Cow;

use wiremock::matchers::{body_partial_json, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::{Content, Embeddable};

struct Task;

impl Embeddable for Task {
    fn embedding_content<'a>(&'a self) -> Vec<(SearchKey, Content<'a>)> {
        vec![
            ("title", Cow::Borrowed("Fix login")),
            ("body", Cow::Borrowed("Steps")),
        ]
    }
}

fn norm(vector: &[f32]) -> f32 {
    vector.iter().map(|v| v * v).sum::<f32>().sqrt()
}

#[test]
fn l2_normalize_scales_to_unit_length() {
    let mut vector = vec![3.0, 4.0];
    l2_normalize(&mut vector).unwrap();
    assert_eq!(vector, vec![0.6, 0.8]);
}

#[test]
fn l2_normalize_rejects_a_zero_vector() {
    assert!(l2_normalize(&mut [0.0, 0.0]).is_err());
}

#[test]
fn truncates_long_input_to_char_cap() {
    let long = "é".repeat(MAX_INPUT_CHARS + 10);
    assert_eq!(
        truncate_for_embedding(&long).chars().count(),
        MAX_INPUT_CHARS
    );
}

#[tokio::test]
async fn embeds_each_field_with_similarity_task_at_index_width_normalized() {
    let server = MockServer::start().await;
    let raw: Vec<f32> = (0..DIMS).map(|i| (i % 7) as f32 + 1.0).collect();
    Mock::given(method("POST"))
        .and(path(
            "/v1beta/models/gemini-embedding-001:batchEmbedContents",
        ))
        .and(header("x-goog-api-key", "google-test-key"))
        .and(body_partial_json(serde_json::json!({
            "requests": [
                {
                    "model": "models/gemini-embedding-001",
                    "content": { "parts": [{ "text": "Fix login" }] },
                    "taskType": "SEMANTIC_SIMILARITY",
                    "outputDimensionality": DIMS,
                },
                {
                    "model": "models/gemini-embedding-001",
                    "content": { "parts": [{ "text": "Steps" }] },
                    "taskType": "SEMANTIC_SIMILARITY",
                    "outputDimensionality": DIMS,
                },
            ]
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "embeddings": [{ "values": raw }, { "values": raw }]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let embedder = GeminiEmbedding::new("google-test-key", server.uri());
    let labeled = embedder.embed(&Task).await.unwrap();

    assert_eq!(labeled.len(), 2);
    assert_eq!(labeled[0].search_key, "title");
    assert_eq!(labeled[0].content, "Fix login");
    assert!((norm(&labeled[0].embedding) - 1.0).abs() < 1e-5);
}

#[tokio::test]
async fn a_google_error_is_an_error() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(429))
        .mount(&server)
        .await;

    let embedder = GeminiEmbedding::new("google-test-key", server.uri());
    assert!(embedder.embed(&Task).await.is_err());
}
