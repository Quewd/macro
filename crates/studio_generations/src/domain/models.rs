//! History rows, page requests, and errors.

use chrono::{DateTime, Utc};
use image_generation::domain::models::{GenerateImageError, ImageAspectRatio, ImageReference};
use serde::{Deserialize, Serialize};

/// Longest page of History one request returns.
pub const MAX_PAGE_SIZE: u32 = 100;

/// Page size when the caller names none.
pub const DEFAULT_PAGE_SIZE: u32 = 60;

/// The model id recorded for the Gemini image model (marketed as Nano Banana).
pub const NANO_BANANA_MODEL_ID: &str = "nano-banana";

/// The Studio tool that makes pictures from a prompt.
pub const IMAGE_TOOL: &str = "image";

/// Longest tool id a History filter accepts.
const MAX_TOOL_ID_BYTES: usize = 40;

/// Longest Assets document or folder id accepted.
const MAX_ASSETS_ID_BYTES: usize = 200;

/// What a generation is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "snake_case")]
pub enum StudioMediaType {
    /// A still picture.
    Image,
    /// A clip.
    Video,
    /// A voice or sound.
    Audio,
}

impl StudioMediaType {
    /// The stored form.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Video => "video",
            Self::Audio => "audio",
        }
    }

    /// The stored form back; `None` for anything else.
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "image" => Some(Self::Image),
            "video" => Some(Self::Video),
            "audio" => Some(Self::Audio),
            _ => None,
        }
    }
}

/// One thing a person made in Studio.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct StudioGeneration {
    /// Generation id (UUIDv7).
    pub id: uuid::Uuid,
    /// The Studio tool that made it, e.g. `image`.
    pub tool: String,
    /// The model that made it, e.g. `nano-banana`.
    pub model: String,
    /// Picture, clip or sound.
    pub media_type: StudioMediaType,
    /// The prompt as the person wrote it.
    pub prompt: String,
    /// Shape as `width:height`, e.g. `3:4`, when one was asked for.
    pub aspect_ratio: Option<String>,
    /// Permanent URL of the media.
    pub url: String,
    /// Static file id, reusable as a reference image.
    pub static_file_id: Option<uuid::Uuid>,
    /// Pixel width, when known.
    pub width: Option<i32>,
    /// Pixel height, when known.
    pub height: Option<i32>,
    /// Its copy in Assets, once saved there.
    pub document_id: Option<String>,
    /// When it was made.
    pub created_at: DateTime<Utc>,
}

/// A row to record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewStudioGeneration {
    /// Generation id (UUIDv7).
    pub id: uuid::Uuid,
    /// Tool id.
    pub tool: String,
    /// Model id.
    pub model: String,
    /// Picture, clip or sound.
    pub media_type: StudioMediaType,
    /// The prompt.
    pub prompt: String,
    /// `width:height`.
    pub aspect_ratio: Option<String>,
    /// Permanent media URL.
    pub url: String,
    /// Static file id.
    pub static_file_id: Option<uuid::Uuid>,
    /// Pixel width.
    pub width: Option<i32>,
    /// Pixel height.
    pub height: Option<i32>,
    /// The copy in the person's Studio folder in Assets, when it was filed
    /// before the row was written.
    pub document_id: Option<String>,
}

/// Where a History page starts: strictly older than this row.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HistoryCursor {
    /// The last row's creation time.
    pub created_at: DateTime<Utc>,
    /// The last row's id, the tiebreak.
    pub id: uuid::Uuid,
}

/// Which History rows to read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HistoryQuery {
    /// Only this tool's rows; all tools when `None`.
    pub tool: Option<String>,
    /// Start after this row; the newest when `None`.
    pub before: Option<HistoryCursor>,
    /// Page size, clamped to `1..=MAX_PAGE_SIZE`.
    pub limit: u32,
}

/// One page of History, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "inbound", derive(utoipa::ToSchema))]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    /// Rows, newest first.
    pub generations: Vec<StudioGeneration>,
    /// Whether older rows exist past the last one.
    pub has_more: bool,
}

/// A picture to make with the image tool.
#[derive(Debug, Clone)]
pub struct StudioImageRequest {
    /// The prompt.
    pub prompt: String,
    /// Requested shape.
    pub aspect_ratio: Option<ImageAspectRatio>,
    /// Up to three references, in prompt order.
    pub reference_images: Vec<ImageReference>,
}

/// Why a Studio request failed.
#[derive(Debug, thiserror::Error)]
pub enum StudioError {
    /// The row does not exist or belongs to someone else.
    #[error("not found")]
    NotFound,
    /// The request is malformed.
    #[error("{0}")]
    BadRequest(String),
    /// Only a person can make things in Studio.
    #[error("Studio needs a signed-in person")]
    UserRequired,
    /// Image generation failed; carries its own public message and status.
    #[error(transparent)]
    Image(#[from] GenerateImageError),
    /// The copy into Assets did not go through; the row is unchanged.
    #[error("not saved to Assets")]
    AssetsUnavailable,
    /// The image is made and paid for but its History row could not be
    /// written; the record sent back keeps it on a retry.
    #[error("not saved to Studio History")]
    NotRecorded(Box<image_generation::domain::models::PendingHistoryRecord>),
    /// Storage failed.
    #[error("internal error")]
    Internal(rootcause::Report),
}

/// Validate a tool id filter.
pub fn validate_tool(tool: &str) -> Result<(), StudioError> {
    let ok = !tool.is_empty()
        && tool.len() <= MAX_TOOL_ID_BYTES
        && tool
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if ok {
        Ok(())
    } else {
        Err(StudioError::BadRequest("unknown tool".into()))
    }
}

/// Validate an Assets document or folder id.
pub fn validate_assets_id(id: &str) -> Result<(), StudioError> {
    let ok = !id.is_empty()
        && id.len() <= MAX_ASSETS_ID_BYTES
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok {
        Ok(())
    } else {
        Err(StudioError::BadRequest("invalid Assets id".into()))
    }
}

/// `width:height` for a requested shape.
pub fn aspect_label(aspect: ImageAspectRatio) -> &'static str {
    aspect.as_ratio()
}
