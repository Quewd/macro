//! [`EmbeddingModel`] backed by Google's Gemini [embeddings API].
//!
//! `gemini-embedding-001` returns 3072 dimensions by default; it is asked for
//! [`DIMS`] (the width the task index stores, shared with OpenAI's
//! `text-embedding-3-small`) and L2-normalized here, since Google normalizes
//! only full-width vectors. Vectors from the two providers are not comparable:
//! an index holds one provider's vectors.
//!
//! [embeddings API]: https://ai.google.dev/gemini-api/docs/embeddings

use std::borrow::Cow;

use anyhow::Context;
use serde::{Deserialize, Serialize};

use super::openai::DIMS;
use crate::{Embeddable, Embedding, EmbeddingModel, LabeledEmbedding, SearchKey};

/// The Gemini model used to produce embeddings.
pub const EMBEDDING_MODEL: &str = "gemini-embedding-001";

/// Google's task type for duplicate detection.
const TASK_TYPE: &str = "SEMANTIC_SIMILARITY";

/// Maximum characters of any single input. `gemini-embedding-001` reads at
/// most 2048 tokens; for largely Latin-script text this stays under it.
const MAX_INPUT_CHARS: usize = 6000;

fn truncate_for_embedding(text: &str) -> Cow<'_, str> {
    if text.chars().count() <= MAX_INPUT_CHARS {
        Cow::Borrowed(text)
    } else {
        Cow::Owned(text.chars().take(MAX_INPUT_CHARS).collect())
    }
}

/// Scales `vector` to unit length. A zero vector has no direction and is an
/// error rather than a silent match for nothing.
pub fn l2_normalize(vector: &mut [f32]) -> anyhow::Result<()> {
    let norm = vector.iter().map(|v| v * v).sum::<f32>().sqrt();
    anyhow::ensure!(norm.is_finite() && norm > 0.0, "embedding has no length");
    for value in vector.iter_mut() {
        *value /= norm;
    }
    Ok(())
}

/// An [`EmbeddingModel`] that calls Gemini's `batchEmbedContents`.
pub struct GeminiEmbedding {
    http: reqwest::Client,
    api_key: String,
    base_url: String,
}

impl GeminiEmbedding {
    /// Creates an embedder authenticated with `api_key`, calling `base_url`
    /// (Google's host, or a stand-in in tests and local stacks).
    pub fn new(api_key: impl Into<String>, base_url: impl Into<String>) -> Self {
        Self {
            http: reqwest::Client::new(),
            api_key: api_key.into(),
            base_url: base_url.into().trim_end_matches('/').to_string(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BatchRequest<'a> {
    requests: Vec<EmbedRequest<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EmbedRequest<'a> {
    model: String,
    content: RequestContent<'a>,
    task_type: &'static str,
    output_dimensionality: usize,
}

#[derive(Serialize)]
struct RequestContent<'a> {
    parts: [Part<'a>; 1],
}

#[derive(Serialize)]
struct Part<'a> {
    text: &'a str,
}

#[derive(Deserialize)]
struct BatchResponse {
    #[serde(default)]
    embeddings: Vec<ResponseEmbedding>,
}

#[derive(Deserialize)]
struct ResponseEmbedding {
    values: Vec<f32>,
}

impl EmbeddingModel<DIMS> for GeminiEmbedding {
    async fn embed(
        &self,
        content: &(dyn Embeddable + Sync),
    ) -> anyhow::Result<Vec<LabeledEmbedding<'static, DIMS>>> {
        let fields: Vec<(SearchKey, String)> = content
            .embedding_content()
            .into_iter()
            .map(|(key, text)| (key, truncate_for_embedding(text.as_ref()).into_owned()))
            .collect();
        if fields.is_empty() {
            return Ok(Vec::new());
        }

        let body = BatchRequest {
            requests: fields
                .iter()
                .map(|(_, text)| EmbedRequest {
                    model: format!("models/{EMBEDDING_MODEL}"),
                    content: RequestContent {
                        parts: [Part { text }],
                    },
                    task_type: TASK_TYPE,
                    output_dimensionality: DIMS,
                })
                .collect(),
        };
        let url = format!(
            "{}/v1beta/models/{EMBEDDING_MODEL}:batchEmbedContents",
            self.base_url
        );
        let response = self
            .http
            .post(url)
            .header("x-goog-api-key", &self.api_key)
            .json(&body)
            .send()
            .await
            .context("Gemini embeddings request failed")?;
        let status = response.status();
        if !status.is_success() {
            let detail = response.text().await.unwrap_or_default();
            genai_telemetry::provider_account::report_provider_error("google", None, &detail);
            anyhow::bail!("Gemini embeddings returned {status}");
        }
        let parsed: BatchResponse = response
            .json()
            .await
            .context("Gemini embeddings response did not parse")?;
        if parsed.embeddings.len() != fields.len() {
            anyhow::bail!(
                "Gemini returned {} embeddings for {} inputs",
                parsed.embeddings.len(),
                fields.len(),
            );
        }

        // batchEmbedContents answers in request order.
        fields
            .into_iter()
            .zip(parsed.embeddings)
            .map(|((search_key, content), returned)| {
                let mut values = returned.values;
                l2_normalize(&mut values)?;
                let embedding: Embedding<DIMS> = values.try_into().map_err(|v: Vec<f32>| {
                    anyhow::anyhow!("expected {DIMS} dimensions, got {}", v.len())
                })?;
                Ok(LabeledEmbedding {
                    search_key,
                    content: Cow::Owned(content),
                    embedding,
                })
            })
            .collect()
    }
}

#[cfg(test)]
mod test;
