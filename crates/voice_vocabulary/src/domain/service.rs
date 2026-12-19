//! Voice vocabulary service implementation.

#[cfg(test)]
mod test;

use quewd_user_id::user_id::MacroUserIdStr;

use crate::domain::models::{
    MAX_DICTIONARY_BYTES, MAX_SNIPPETS_BYTES, VoiceVocabulary, VoiceVocabularyError,
};
use crate::domain::ports::{VoiceVocabularyRepo, VoiceVocabularyService};

/// Concrete service backed by a [VoiceVocabularyRepo].
#[derive(Debug, Clone)]
pub struct VoiceVocabularyServiceImpl<R> {
    repo: R,
}

impl<R: VoiceVocabularyRepo> VoiceVocabularyServiceImpl<R> {
    /// Create a service backed by the provided repository.
    pub fn new(repo: R) -> Self {
        Self { repo }
    }
}

impl<R: VoiceVocabularyRepo> VoiceVocabularyService for VoiceVocabularyServiceImpl<R> {
    #[tracing::instrument(err, skip_all)]
    async fn get(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> Result<VoiceVocabulary, VoiceVocabularyError> {
        self.repo
            .get(user_id)
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?
            .map(Option::unwrap_or_default)
            .ok_or(VoiceVocabularyError::UserNotFound)
    }

    // The words themselves are the user's; only their sizes are logged.
    #[tracing::instrument(err, skip_all, fields(
        dictionary_bytes = vocabulary.dictionary.len(),
        snippets_bytes = vocabulary.snippets.len(),
    ))]
    async fn set(
        &self,
        user_id: &MacroUserIdStr<'_>,
        vocabulary: VoiceVocabulary,
    ) -> Result<(), VoiceVocabularyError> {
        if vocabulary.dictionary.len() > MAX_DICTIONARY_BYTES
            || vocabulary.snippets.len() > MAX_SNIPPETS_BYTES
        {
            return Err(VoiceVocabularyError::TooLong);
        }
        let stored = self
            .repo
            .set(user_id, &vocabulary)
            .await
            .map_err(|e| rootcause::Report::new(e).into_dynamic())?;
        if !stored {
            return Err(VoiceVocabularyError::UserNotFound);
        }
        Ok(())
    }
}
