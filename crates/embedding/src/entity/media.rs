//! Media (image and video segment) embedding records.
//!
//! The GPU indexer writes one JSONL line per image or per video segment; the
//! importer reads them with [`parse_jsonl_line`], checks each against the
//! [`MediaModel`] the index was built for, and writes them to the media index.
//! Query text is encoded by the same model, so text and media vectors share
//! one space.
use serde::{Deserialize, Serialize};

/// How far from 1.0 a vector's L2 norm may be before it is rejected.
pub const NORM_TOLERANCE: f32 = 1e-2;

/// The model whose vectors an index holds. Records from any other model, or
/// of any other dimension, are rejected so one index never mixes spaces.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MediaModel {
    /// Identifier of the embedding model, as the indexer wrote it.
    pub model_id: String,
    /// Length of every vector.
    pub dim: usize,
}

/// One embedded image, or one embedded segment of a video.
///
/// Images carry `segment_start_ms == segment_end_ms == 0`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MediaSegmentRecord {
    /// The Quewd document (file) the media belongs to.
    pub document_id: String,
    /// Hash of the file content the vector was computed from.
    pub content_hash: String,
    /// Embedding model that produced `embedding`.
    pub model_id: String,
    /// Segment start, in milliseconds from the start of the video.
    pub segment_start_ms: u64,
    /// Segment end, in milliseconds from the start of the video.
    pub segment_end_ms: u64,
    /// L2-normalised embedding.
    pub embedding: Vec<f32>,
}

/// Why a record was refused.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum MediaRecordError {
    /// The line was not a record.
    #[error("not a media record: {0}")]
    Malformed(String),
    /// A required text field was empty.
    #[error("{0} is empty")]
    EmptyField(&'static str),
    /// The record came from another model than the index's.
    #[error("model_id {found:?} does not match the index model {expected:?}")]
    WrongModel {
        /// Model the index holds.
        expected: String,
        /// Model the record names.
        found: String,
    },
    /// The vector has the wrong length.
    #[error("embedding has {found} dimensions, the index holds {expected}")]
    WrongDimension {
        /// Dimension the index holds.
        expected: usize,
        /// Length of the record's vector.
        found: usize,
    },
    /// The vector holds NaN or an infinite value.
    #[error("embedding holds a value that is not finite")]
    NotFinite,
    /// The vector is not unit length.
    #[error("embedding is not L2-normalised (norm {0})")]
    NotNormalised(f32),
    /// The segment ends before it starts, or an image carries one time only.
    #[error("segment times {start}..{end} are not a range")]
    BadSegment {
        /// Start, in milliseconds.
        start: u64,
        /// End, in milliseconds.
        end: u64,
    },
}

impl MediaSegmentRecord {
    /// Whether this record stands for a still image.
    pub fn is_image(&self) -> bool {
        self.segment_start_ms == 0 && self.segment_end_ms == 0
    }

    /// Checks the record against the model the index was built for.
    pub fn validate(&self, model: &MediaModel) -> Result<(), MediaRecordError> {
        if self.document_id.trim().is_empty() {
            return Err(MediaRecordError::EmptyField("document_id"));
        }
        if self.content_hash.trim().is_empty() {
            return Err(MediaRecordError::EmptyField("content_hash"));
        }
        if self.model_id != model.model_id {
            return Err(MediaRecordError::WrongModel {
                expected: model.model_id.clone(),
                found: self.model_id.clone(),
            });
        }
        if self.embedding.len() != model.dim {
            return Err(MediaRecordError::WrongDimension {
                expected: model.dim,
                found: self.embedding.len(),
            });
        }
        if self.embedding.iter().any(|v| !v.is_finite()) {
            return Err(MediaRecordError::NotFinite);
        }
        let norm = self.embedding.iter().map(|v| v * v).sum::<f32>().sqrt();
        if (norm - 1.0).abs() > NORM_TOLERANCE {
            return Err(MediaRecordError::NotNormalised(norm));
        }
        if self.segment_end_ms < self.segment_start_ms
            || (self.segment_end_ms == self.segment_start_ms && self.segment_start_ms != 0)
        {
            return Err(MediaRecordError::BadSegment {
                start: self.segment_start_ms,
                end: self.segment_end_ms,
            });
        }
        Ok(())
    }

    /// The id the segment is stored under. The same file content, model and
    /// segment always land on the same id, so an import can be run again.
    pub fn index_id(&self) -> String {
        format!(
            "{}:{}:{}:{}",
            self.document_id, self.model_id, self.content_hash, self.segment_start_ms
        )
    }
}

/// Parses one JSONL line. Does not check the record against a model; see
/// [`MediaSegmentRecord::validate`].
pub fn parse_jsonl_line(line: &str) -> Result<MediaSegmentRecord, MediaRecordError> {
    serde_json::from_str(line).map_err(|e| MediaRecordError::Malformed(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model() -> MediaModel {
        MediaModel {
            model_id: "m".into(),
            dim: 2,
        }
    }

    fn record() -> MediaSegmentRecord {
        MediaSegmentRecord {
            document_id: "d".into(),
            content_hash: "h".into(),
            model_id: "m".into(),
            segment_start_ms: 2000,
            segment_end_ms: 4000,
            embedding: vec![0.6, 0.8],
        }
    }

    #[test]
    fn accepts_a_unit_vector_segment() {
        assert_eq!(record().validate(&model()), Ok(()));
    }

    #[test]
    fn accepts_an_image_with_zero_times() {
        let mut r = record();
        r.segment_start_ms = 0;
        r.segment_end_ms = 0;
        assert!(r.is_image());
        assert_eq!(r.validate(&model()), Ok(()));
    }

    #[test]
    fn rejects_other_model_dimension_norm_and_times() {
        let mut r = record();
        r.model_id = "other".into();
        assert!(matches!(
            r.validate(&model()),
            Err(MediaRecordError::WrongModel { .. })
        ));
        let mut r = record();
        r.embedding = vec![1.0];
        assert!(matches!(
            r.validate(&model()),
            Err(MediaRecordError::WrongDimension { .. })
        ));
        let mut r = record();
        r.embedding = vec![3.0, 4.0];
        assert!(matches!(
            r.validate(&model()),
            Err(MediaRecordError::NotNormalised(_))
        ));
        let mut r = record();
        r.embedding = vec![f32::NAN, 1.0];
        assert_eq!(r.validate(&model()), Err(MediaRecordError::NotFinite));
        let mut r = record();
        r.segment_end_ms = 1000;
        assert!(matches!(
            r.validate(&model()),
            Err(MediaRecordError::BadSegment { .. })
        ));
    }

    #[test]
    fn parses_a_jsonl_line_and_ids_are_stable() {
        let line = r#"{"document_id":"d","content_hash":"h","model_id":"m","segment_start_ms":2000,"segment_end_ms":4000,"embedding":[0.6,0.8]}"#;
        let r = parse_jsonl_line(line).unwrap();
        assert_eq!(r, record());
        assert_eq!(r.index_id(), "d:m:h:2000");
        assert!(matches!(
            parse_jsonl_line("{"),
            Err(MediaRecordError::Malformed(_))
        ));
    }
}
