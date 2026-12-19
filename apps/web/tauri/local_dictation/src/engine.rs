use std::path::Path;
use std::sync::Mutex;
use transcribe_cpp::{Model, RunOptions, Session};

/// The rate the model takes: 16 kHz mono, samples in [-1, 1].
pub const SAMPLE_RATE: u32 = 16_000;
/// Longest take accepted in one go. Longer talk is cut by the caller.
pub const MAX_SECONDS: u32 = 300;

#[derive(Debug, thiserror::Error)]
pub enum TranscribeError {
    #[error("the speech model could not start: {0}")]
    Load(String),
    #[error("there was no audio")]
    Empty,
    #[error("the recording is longer than {MAX_SECONDS} seconds")]
    TooLong,
    #[error("transcription failed: {0}")]
    Run(String),
}

/// A loaded model. Loading takes a moment, so it is done once and reused.
pub struct Transcriber {
    session: Mutex<Session>,
}

impl Transcriber {
    pub fn load(model: &Path) -> Result<Self, TranscribeError> {
        let session = Model::load(model)
            .and_then(|model| model.session())
            .map_err(|e| TranscribeError::Load(e.to_string()))?;
        Ok(Self {
            session: Mutex::new(session),
        })
    }

    /// Turn 16 kHz mono PCM into text.
    pub fn transcribe(&self, pcm: &[f32]) -> Result<String, TranscribeError> {
        validate(pcm)?;
        let mut session = self.session.lock().unwrap_or_else(|e| e.into_inner());
        let result = session
            .run(pcm, &RunOptions::default())
            .map_err(|e| TranscribeError::Run(e.to_string()))?;
        Ok(result.text.trim().to_owned())
    }
}

fn validate(pcm: &[f32]) -> Result<(), TranscribeError> {
    if pcm.is_empty() {
        return Err(TranscribeError::Empty);
    }
    if pcm.len() > (SAMPLE_RATE * MAX_SECONDS) as usize {
        return Err(TranscribeError::TooLong);
    }
    Ok(())
}

/// The webview sends PCM as little-endian f32 bytes.
pub fn pcm_from_le_bytes(bytes: &[u8]) -> Option<Vec<f32>> {
    if bytes.len() % 4 != 0 {
        return None;
    }
    Some(
        bytes
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_and_overlong_audio_are_refused() {
        assert!(matches!(validate(&[]), Err(TranscribeError::Empty)));
        let long = vec![0.0; (SAMPLE_RATE * MAX_SECONDS) as usize + 1];
        assert!(matches!(validate(&long), Err(TranscribeError::TooLong)));
        assert!(validate(&[0.0; 16_000]).is_ok());
    }

    #[test]
    fn pcm_round_trips_through_le_bytes() {
        let samples = [0.0f32, 0.5, -0.25];
        let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(pcm_from_le_bytes(&bytes).unwrap(), samples);
        assert!(pcm_from_le_bytes(&bytes[..5]).is_none());
    }
}
