//! Outbound adapters implementing the dictation ports.

pub mod gemini;
pub mod media;
pub mod speech;
pub mod whisper;

pub use gemini::GeminiTranscriber;
pub use media::SymphoniaRecordingInspector;
pub use speech::{SpeechProviderError, SpeechTranscriber, usable_key};
pub use whisper::{OpenaiApiKey, WhisperTranscriber};
