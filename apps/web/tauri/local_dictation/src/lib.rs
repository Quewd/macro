//! On-device dictation for the desktop app.
//!
//! Speech transcribed here does not leave the machine: a pinned Parakeet model, downloaded
//! once and checked against its SHA-256, is run by `transcribe-cpp`
//! (transcribe.cpp, the engine under Handy, MIT). The webview records and
//! resamples to 16 kHz mono; this crate turns that PCM into text.

mod engine;
mod model;

pub use engine::{MAX_SECONDS, SAMPLE_RATE, TranscribeError, Transcriber, pcm_from_le_bytes};
pub use model::{DEFAULT_MODEL, ModelError, ModelSpec, ensure_model, model_path};
