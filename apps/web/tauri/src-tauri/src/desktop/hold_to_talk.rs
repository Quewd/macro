//! A global hold-to-talk key for dictation, Voice Yap and Assist.
//!
//! Hold Control+Option+Space anywhere on the machine: the app comes forward
//! and the page records into the composer you were last in; let go and the
//! words land there (as plain text, a Yap or an Assist, per the composer's
//! mode). The page does the recording; this only reports key down and up as
//! `hold-to-talk` events (`{ "pressed": bool }`).

use crate::AppRuntime;
use tauri::plugin::TauriPlugin;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Builder, Code, Modifiers, Shortcut, ShortcutState};

const EVENT: &str = "hold-to-talk";

pub(crate) fn shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

pub(crate) fn plugin() -> TauriPlugin<AppRuntime> {
    Builder::new()
        .with_handler(|app, _shortcut, event| {
            let pressed = event.state() == ShortcutState::Pressed;
            if pressed {
                super::main_window::reveal(app);
            }
            if let Some(label) = super::main_window::main_label(app) {
                if let Some(window) = app.get_webview_window(&label) {
                    let _ = window.emit(EVENT, serde_json::json!({ "pressed": pressed }));
                }
            }
        })
        .build()
}

/// Claims the key. A key another app already holds is logged and skipped: the
/// composer's mic button still works.
pub(crate) fn register(app: &tauri::AppHandle<AppRuntime>) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    if let Err(error) = app.global_shortcut().register(shortcut()) {
        tracing::warn!("hold-to-talk key unavailable: {error}");
    }
}
