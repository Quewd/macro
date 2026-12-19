//! Ports (trait contracts) for the voice vocabulary domain.

use quewd_user_id::user_id::MacroUserIdStr;

use crate::domain::models::{VoiceVocabulary, VoiceVocabularyError};

/// Outbound persistence port.
pub trait VoiceVocabularyRepo: Send + Sync + 'static {
    /// The error type returned by repository operations.
    type Err: std::error::Error + Send + Sync + 'static;

    /// The user's vocabulary. The outer `None` means the user does not exist;
    /// the inner `None` means they never saved one.
    fn get(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<Option<VoiceVocabulary>>, Self::Err>> + Send;

    /// Replace the user's vocabulary. Returns `false` when the user does not exist.
    fn set(
        &self,
        user_id: &MacroUserIdStr<'_>,
        vocabulary: &VoiceVocabulary,
    ) -> impl Future<Output = Result<bool, Self::Err>> + Send;
}

/// Inbound service port, used by drivers (HTTP).
pub trait VoiceVocabularyService: Send + Sync + 'static {
    /// The user's vocabulary; empty when they never saved one.
    fn get(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<VoiceVocabulary, VoiceVocabularyError>> + Send;

    /// Replace the user's vocabulary.
    fn set(
        &self,
        user_id: &MacroUserIdStr<'_>,
        vocabulary: VoiceVocabulary,
    ) -> impl Future<Output = Result<(), VoiceVocabularyError>> + Send;
}
