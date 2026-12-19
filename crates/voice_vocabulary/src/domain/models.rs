//! Domain models for the voice vocabulary.

/// Longest dictionary, in bytes: a few thousand names and terms.
pub const MAX_DICTIONARY_BYTES: usize = 20_000;
/// Longest snippets text, in bytes.
pub const MAX_SNIPPETS_BYTES: usize = 50_000;

/// What a person has told dictation to spell their way, as the two text lists
/// they edit in Settings. Empty text means none.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
#[cfg_attr(
    feature = "inbound",
    derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema)
)]
pub struct VoiceVocabulary {
    /// Names and terms to spell their way, one per line.
    pub dictionary: String,
    /// Spoken triggers and the text they become, `trigger => text`, one per line.
    pub snippets: String,
}

/// Errors returned by the voice vocabulary service.
#[derive(Debug, thiserror::Error)]
pub enum VoiceVocabularyError {
    /// The user does not exist.
    #[error("user not found")]
    UserNotFound,
    /// The dictionary or snippets are over their size limit.
    #[error("the dictionary or snippets are too long")]
    TooLong,
    /// Any other internal error.
    #[error("internal voice vocabulary error: {0:?}")]
    Internal(rootcause::Report),
}

impl From<rootcause::Report> for VoiceVocabularyError {
    fn from(report: rootcause::Report) -> Self {
        VoiceVocabularyError::Internal(report)
    }
}
