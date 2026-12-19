//! Provider choice made once at startup: Whisper when a usable OpenAI key
//! exists, otherwise Gemini audio transcription.

use super::{
    gemini::{GeminiConfigError, GeminiTranscriber},
    whisper::{OpenaiApiKey, WhisperConfigError, WhisperTranscriber},
};
use crate::domain::{DictationError, Recording, Transcript, TranscriptionProvider};

/// A real provider key is at least this long; shorter values are placeholders.
const MIN_KEY_LEN: usize = 20;

/// The trimmed key when it could work, else nothing. Same test as the model
/// router: at least 20 characters, no whitespace.
#[must_use]
pub fn usable_key(value: Option<&str>) -> Option<&str> {
    let key = value?.trim();
    (key.len() >= MIN_KEY_LEN && !key.contains(char::is_whitespace)).then_some(key)
}

/// Speech-to-text through whichever provider the deployment can call.
pub enum SpeechTranscriber {
    /// OpenAI Whisper.
    Whisper(Box<WhisperTranscriber>),
    /// Gemini audio transcription.
    Gemini(GeminiTranscriber),
}

/// Startup failures for [`SpeechTranscriber::from_keys`].
#[derive(Debug, thiserror::Error)]
pub enum SpeechProviderError {
    /// Neither key looks usable.
    #[error("dictation needs a usable OPENAI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY")]
    NoUsableKey,
    /// Whisper setup failed.
    #[error(transparent)]
    Whisper(#[from] WhisperConfigError),
    /// Gemini setup failed.
    #[error(transparent)]
    Gemini(#[from] GeminiConfigError),
}

impl SpeechTranscriber {
    /// Whisper first when the OpenAI key looks usable, else Gemini.
    pub fn from_keys(
        openai: Option<&OpenaiApiKey>,
        google: Option<&str>,
    ) -> Result<Self, SpeechProviderError> {
        if let Some(key) = openai.filter(|key| usable_key(Some(key.as_ref())).is_some()) {
            return Ok(Self::Whisper(Box::new(WhisperTranscriber::new(key)?)));
        }
        if let Some(key) = usable_key(google) {
            return Ok(Self::Gemini(GeminiTranscriber::new(key)?));
        }
        Err(SpeechProviderError::NoUsableKey)
    }

    /// Which provider was chosen, for the startup log.
    #[must_use]
    pub fn name(&self) -> &'static str {
        match self {
            Self::Whisper(_) => "whisper",
            Self::Gemini(_) => "gemini",
        }
    }
}

impl TranscriptionProvider for SpeechTranscriber {
    fn model_id(&self) -> &'static str {
        match self {
            Self::Whisper(inner) => inner.model_id(),
            Self::Gemini(inner) => inner.model_id(),
        }
    }

    async fn transcribe(&self, recording: Recording) -> Result<Transcript, DictationError> {
        match self {
            Self::Whisper(inner) => inner.transcribe(recording).await,
            Self::Gemini(inner) => inner.transcribe(recording).await,
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn placeholders_and_blanks_are_not_keys() {
        assert_eq!(usable_key(None), None);
        assert_eq!(usable_key(Some("  short ")), None);
        assert_eq!(usable_key(Some("has a space in it, long enough")), None);
        assert_eq!(
            usable_key(Some(" sk-0123456789abcdefghij ")),
            Some("sk-0123456789abcdefghij")
        );
    }

    #[test]
    fn a_placeholder_openai_key_falls_back_to_gemini() {
        let openai = OpenaiApiKey::new_testing("placeholder");
        let google = "AIzaSy0123456789abcdefghij";
        let chosen = SpeechTranscriber::from_keys(Some(&openai), Some(google)).unwrap();
        assert_eq!(chosen.name(), "gemini");
    }

    #[test]
    fn a_real_openai_key_keeps_whisper_first() {
        let openai = OpenaiApiKey::new_testing("sk-0123456789abcdefghij");
        let google = "AIzaSy0123456789abcdefghij";
        let chosen = SpeechTranscriber::from_keys(Some(&openai), Some(google)).unwrap();
        assert_eq!(chosen.name(), "whisper");
    }

    #[test]
    fn no_usable_key_is_a_startup_error() {
        let openai = OpenaiApiKey::new_testing("x");
        assert!(matches!(
            SpeechTranscriber::from_keys(Some(&openai), None),
            Err(SpeechProviderError::NoUsableKey)
        ));
    }
}
