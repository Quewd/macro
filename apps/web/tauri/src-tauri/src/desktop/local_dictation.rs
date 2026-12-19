//! On-device speech to text for dictation, Voice Yap and Assist.
//!
//! The page records, decodes to 16 kHz mono and hands the samples here as
//! little-endian f32 bytes; a pinned Parakeet model run by transcribe.cpp (the
//! engine under Handy, MIT) answers with text. Audio sent here stays on the
//! machine; the page sends it to the cloud instead when this is off or not
//! ready. The model (about 135 MB) downloads only when the user turns on-device
//! dictation on (`local_dictation_prepare`), checked against its SHA-256, and
//! loads on first use. macOS only for now; other desktops answer "unsupported" and
//! the page keeps using cloud dictation.

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};
#[cfg(target_os = "macos")]
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Readiness {
    /// This build has no on-device engine.
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    Unsupported,
    /// The engine is here; the model has not been downloaded.
    NeedsModel,
    /// The model is on disk and checked; it loads on first use.
    Ready,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalDictationStatus {
    readiness: Readiness,
    model: Option<&'static str>,
}

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use local_dictation::{DEFAULT_MODEL, Transcriber, ensure_model, model_path};
    use std::path::PathBuf;
    use std::sync::Arc;

    fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
        app.path()
            .app_local_data_dir()
            .map(|dir| dir.join("speech-models"))
            .map_err(|e| e.to_string())
    }

    pub(crate) async fn status(app: &AppHandle) -> LocalDictationStatus {
        let ready = models_dir(app)
            .map(|dir| model_path(&dir, &DEFAULT_MODEL))
            .ok()
            .and_then(|path| std::fs::metadata(path).ok())
            .is_some_and(|meta| meta.len() == DEFAULT_MODEL.size);
        LocalDictationStatus {
            readiness: if ready {
                Readiness::Ready
            } else {
                Readiness::NeedsModel
            },
            model: Some(DEFAULT_MODEL.id),
        }
    }

    pub(crate) async fn prepare(app: &AppHandle) -> Result<(), String> {
        let dir = models_dir(app)?;
        let emitter = app.clone();
        let mut last = 0u64;
        ensure_model(&dir, &DEFAULT_MODEL, move |done, total| {
            let pct = done * 100 / total.max(1);
            if pct != last {
                last = pct;
                let _ = emitter.emit("local-dictation-download", pct);
            }
        })
        .await
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(crate) async fn transcribe(app: &AppHandle, pcm: Vec<f32>) -> Result<String, String> {
        let state = app.state::<LocalDictationState>();
        let existing = state.loaded.lock().unwrap().clone();
        let transcriber = match existing {
            Some(t) => t,
            None => {
                if !matches!(status(app).await.readiness, Readiness::Ready) {
                    return Err("the on-device speech model is not downloaded".into());
                }
                let path = model_path(&models_dir(app)?, &DEFAULT_MODEL);
                let t = tokio::task::spawn_blocking(move || Transcriber::load(&path))
                    .await
                    .map_err(|e| e.to_string())?
                    .map_err(|e| e.to_string())?;
                let t = Arc::new(t);
                *state.loaded.lock().unwrap() = Some(t.clone());
                t
            }
        };
        tokio::task::spawn_blocking(move || transcriber.transcribe(&pcm))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())
    }

    pub(crate) fn pcm_from_le_bytes(bytes: &[u8]) -> Option<Vec<f32>> {
        local_dictation::pcm_from_le_bytes(bytes)
    }
}

/// The loaded model, shared by every dictation.
#[derive(Default)]
pub(crate) struct LocalDictationState {
    #[cfg(target_os = "macos")]
    loaded: std::sync::Mutex<Option<std::sync::Arc<local_dictation::Transcriber>>>,
}

/// These commands serve the app's own page only: any other window (a browser
/// tab's webview, a popup) is refused.
fn require_main_window(
    app: &tauri::AppHandle,
    window: &tauri::WebviewWindow,
) -> Result<(), String> {
    match super::main_window::main_label(app) {
        Some(label) if label == window.label() => Ok(()),
        _ => Err("on-device dictation is only available to the main window".into()),
    }
}

#[tauri::command]
pub(crate) async fn local_dictation_status(
    #[allow(unused)] app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<LocalDictationStatus, String> {
    require_main_window(&app, &window)?;
    #[cfg(target_os = "macos")]
    return Ok(imp::status(&app).await);
    #[cfg(not(target_os = "macos"))]
    Ok(LocalDictationStatus {
        readiness: Readiness::Unsupported,
        model: None,
    })
}

/// Downloads and verifies the model, reporting `local-dictation-download`
/// events (percent) while it does.
#[tauri::command]
pub(crate) async fn local_dictation_prepare(
    #[allow(unused)] app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    require_main_window(&app, &window)?;
    #[cfg(target_os = "macos")]
    return imp::prepare(&app).await;
    #[cfg(not(target_os = "macos"))]
    Err("on-device dictation is not available on this platform".into())
}

/// The request body is the raw samples (little-endian f32, 16 kHz mono), so
/// they cross IPC as bytes and not as a JSON array.
#[tauri::command]
pub(crate) async fn local_dictation_transcribe(
    #[allow(unused)] app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request: Request<'_>,
) -> Result<String, String> {
    require_main_window(&app, &window)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw audio bytes".into());
    };
    // Refuse before decoding: five minutes of 16 kHz f32 is the longest take.
    const MAX_BYTES: usize = 16_000 * 300 * 4;
    if bytes.len() > MAX_BYTES {
        return Err("the recording is too long".into());
    }
    #[cfg(target_os = "macos")]
    {
        let pcm = imp::pcm_from_le_bytes(bytes).ok_or("audio is not a whole number of samples")?;
        return imp::transcribe(&app, pcm).await;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = bytes;
        Err("on-device dictation is not available on this platform".into())
    }
}
