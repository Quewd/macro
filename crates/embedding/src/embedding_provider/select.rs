//! Picks the embedding provider for the task index from the configured keys.

use super::gemini::GeminiEmbedding;
use super::openai::{DIMS, TextEmbedding3Small};
use crate::{Embeddable, EmbeddingModel, LabeledEmbedding};

/// Which provider embeds tasks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    /// OpenAI's `text-embedding-3-small`.
    OpenAi,
    /// Google's `gemini-embedding-001`.
    Gemini,
}

/// OpenAI when its key is usable, Gemini otherwise. A usable key is at least
/// 20 characters with no whitespace, so an empty value or a placeholder such
/// as a local stack's stub key falls through to Gemini.
pub fn choose_provider(openai_key: &str) -> Provider {
    if is_usable_key(openai_key) {
        Provider::OpenAi
    } else {
        Provider::Gemini
    }
}

fn is_usable_key(key: &str) -> bool {
    key.chars().count() >= 20 && !key.chars().any(char::is_whitespace)
}

/// The task embedder: OpenAI's `text-embedding-3-small` or Gemini's
/// `gemini-embedding-001`, both at [`DIMS`] dimensions.
pub enum TaskEmbedder {
    /// Embeds with OpenAI.
    OpenAi(Box<TextEmbedding3Small>),
    /// Embeds with Gemini.
    Gemini(GeminiEmbedding),
}

impl TaskEmbedder {
    /// Builds the embedder [`choose_provider`] picks for `openai_key`.
    pub fn from_keys(openai_key: &str, google_key: &str, google_base_url: &str) -> Self {
        match choose_provider(openai_key) {
            Provider::OpenAi => Self::OpenAi(Box::new(TextEmbedding3Small::new(openai_key))),
            Provider::Gemini => Self::Gemini(GeminiEmbedding::new(google_key, google_base_url)),
        }
    }

    /// The provider this embedder calls.
    pub fn provider(&self) -> Provider {
        match self {
            Self::OpenAi(_) => Provider::OpenAi,
            Self::Gemini(_) => Provider::Gemini,
        }
    }
}

impl EmbeddingModel<DIMS> for TaskEmbedder {
    async fn embed(
        &self,
        content: &(dyn Embeddable + Sync),
    ) -> anyhow::Result<Vec<LabeledEmbedding<'static, DIMS>>> {
        match self {
            Self::OpenAi(embedder) => embedder.embed(content).await,
            Self::Gemini(embedder) => embedder.embed(content).await,
        }
    }
}

#[cfg(test)]
mod test;
