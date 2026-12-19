//! A global hold-to-talk key for dictation, Voice Yap and Assist.
//!
//! Off until the user picks a key in Settings. Hold it anywhere on the machine: the app comes forward
//! and the page records into the composer you were last in; let go and the
//! words land there (as plain text, a Yap or an Assist, per the composer's
//! mode). The page does the recording; this only reports key down and up as
//! `hold-to-talk` events (`{ "pressed": bool, "background": bool }`).

use crate::AppRuntime;
use tauri::plugin::TauriPlugin;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Builder, Shortcut, ShortcutState};

const EVENT: &str = "hold-to-talk";

pub(crate) fn plugin() -> TauriPlugin<AppRuntime> {
    Builder::new()
        .with_handler(|app, _shortcut, event| {
            let pressed = event.state() == ShortcutState::Pressed;
            let label = super::main_window::main_label(app);
            let window = label.as_deref().and_then(|label| app.get_webview_window(label));
            // With dictating into other apps on, a press while Quewd is not the
            // app in front keeps it there: the words go to that app's field.
            let background = app
                .try_state::<super::paste_text::PasteMode>()
                .is_some_and(|mode| mode.0.load(std::sync::atomic::Ordering::SeqCst))
                && window
                    .as_ref()
                    .is_some_and(|window| !window.is_focused().unwrap_or(true));
            if pressed && !background {
                super::main_window::reveal(app);
            }
            if let Some(window) = window {
                let _ = window.emit(
                    EVENT,
                    serde_json::json!({ "pressed": pressed, "background": background }),
                );
            }
        })
        .build()
}

/// The key in use, so changing it lets go of the old one.
#[derive(Default)]
pub(crate) struct HoldToTalkKey(std::sync::Mutex<Option<Shortcut>>);

/// Turns the hold-to-talk key on (`Some("Control+Alt+Space")`) or off
/// (`None`). It is off until the user picks a key in Settings, and a key
/// another app or macOS already holds is reported, not swallowed.
#[tauri::command]
pub(crate) fn hold_to_talk_set(
    app: tauri::AppHandle<AppRuntime>,
    window: tauri::WebviewWindow<AppRuntime>,
    state: tauri::State<'_, HoldToTalkKey>,
    accelerator: Option<String>,
) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    if super::main_window::main_label(&app).as_deref() != Some(window.label()) {
        return Err("only the main window can set the hold-to-talk key".into());
    }
    let next = match accelerator.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(text) => Some(text.parse::<Shortcut>().map_err(|e| e.to_string())?),
    };
    let mut current = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(old) = current.take() {
        let _ = app.global_shortcut().unregister(old);
    }
    if let Some(shortcut) = next {
        app.global_shortcut()
            .register(shortcut)
            .map_err(|e| format!("that key is already in use: {e}"))?;
        *current = Some(shortcut);
    }
    Ok(())
}
