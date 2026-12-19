use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tokio::io::AsyncWriteExt;

/// A model pinned by revision and hash, from Handy's published catalog.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelSpec {
    pub id: &'static str,
    pub repository: &'static str,
    pub revision: &'static str,
    pub filename: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    pub license: &'static str,
}

/// Parakeet TDT/CTC 110M, 8-bit: English, about 135 MB, a fraction of a
/// second for a spoken sentence on Apple Silicon (CC-BY-4.0, NVIDIA).
pub const DEFAULT_MODEL: ModelSpec = ModelSpec {
    id: "parakeet-tdt_ctc-110m",
    repository: "handy-computer/parakeet-tdt_ctc-110m-gguf",
    revision: "9d66d34f9e1594075c5dd72c90c0f4c321b29f21",
    filename: "parakeet-tdt_ctc-110m-Q8_0.gguf",
    size: 135_373_280,
    sha256: "7dd44c74a331d788a4e5f8b16913b3feb29ced22cf5613aad0e0f6cd30516296",
    license: "cc-by-4.0",
};

#[derive(Debug, thiserror::Error)]
pub enum ModelError {
    #[error("download failed: {0}")]
    Download(String),
    #[error("the downloaded model is not the pinned file (sha256 {found})")]
    HashMismatch { found: String },
    #[error("could not write the model: {0}")]
    Io(#[from] std::io::Error),
}

impl ModelSpec {
    pub fn url(&self) -> String {
        format!(
            "https://huggingface.co/{}/resolve/{}/{}",
            self.repository, self.revision, self.filename
        )
    }
}

/// Where the model lives under `models_dir`.
pub fn model_path(models_dir: &Path, spec: &ModelSpec) -> PathBuf {
    models_dir.join(spec.id).join(spec.filename)
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// A model file is usable only when it is the pinned size and hash.
async fn is_verified(path: &Path, spec: &ModelSpec) -> bool {
    let Ok(meta) = tokio::fs::metadata(path).await else {
        return false;
    };
    if meta.len() != spec.size {
        return false;
    }
    let Ok(bytes) = tokio::fs::read(path).await else {
        return false;
    };
    sha256_hex(&bytes) == spec.sha256
}

/// The verified model file, downloading it first when missing or damaged.
/// `progress` gets `(bytes so far, total)`. The file is written beside its
/// final name and moved into place only after the hash matches, so a
/// cancelled or corrupt download is never loaded.
pub async fn ensure_model(
    models_dir: &Path,
    spec: &ModelSpec,
    mut progress: impl FnMut(u64, u64),
) -> Result<PathBuf, ModelError> {
    let path = model_path(models_dir, spec);
    if is_verified(&path, spec).await {
        return Ok(path);
    }
    tokio::fs::create_dir_all(path.parent().expect("model path has a parent")).await?;
    let partial = path.with_extension("part");
    let response = reqwest::get(spec.url())
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| ModelError::Download(e.to_string()))?;
    let mut file = tokio::fs::File::create(&partial).await?;
    let mut hasher = Sha256::new();
    let mut done = 0u64;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| ModelError::Download(e.to_string()))?;
        hasher.update(&chunk);
        file.write_all(&chunk).await?;
        done += chunk.len() as u64;
        progress(done, spec.size);
    }
    file.flush().await?;
    drop(file);
    let found: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if found != spec.sha256 {
        let _ = tokio::fs::remove_file(&partial).await;
        return Err(ModelError::HashMismatch { found });
    }
    tokio::fs::rename(&partial, &path).await?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_is_pinned_to_the_revision() {
        assert_eq!(
            DEFAULT_MODEL.url(),
            "https://huggingface.co/handy-computer/parakeet-tdt_ctc-110m-gguf/resolve/9d66d34f9e1594075c5dd72c90c0f4c321b29f21/parakeet-tdt_ctc-110m-Q8_0.gguf"
        );
    }

    #[tokio::test]
    async fn a_file_with_the_wrong_hash_is_not_verified() {
        let dir = std::env::temp_dir().join(format!("local-dictation-{}", std::process::id()));
        let path = model_path(&dir, &DEFAULT_MODEL);
        tokio::fs::create_dir_all(path.parent().unwrap())
            .await
            .unwrap();
        tokio::fs::write(&path, vec![0u8; DEFAULT_MODEL.size as usize])
            .await
            .unwrap();
        assert!(!is_verified(&path, &DEFAULT_MODEL).await);
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }

    #[test]
    fn sha256_hex_is_lowercase_hex() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
