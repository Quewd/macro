//! Types dictated text into whatever app has the cursor (macOS), for the
//! hold-to-talk key when the user has opted in to dictating into other apps.
//!
//! Opt-in and permissioned: nothing here runs until the page asks, and the
//! first ask raises macOS's own Accessibility prompt (`CGRequestPostEventAccess`).
//! The text goes through the clipboard and a synthetic Cmd+V; the previous
//! clipboard text is put back afterwards. A clipboard that holds something
//! other than text is never overwritten.

use crate::AppRuntime;
use std::sync::atomic::{AtomicBool, Ordering};

/// Whether the hold-to-talk key should leave Quewd in the background and send
/// the words to the focused app. Off until the page turns it on.
#[derive(Default)]
pub(crate) struct PasteMode(pub(crate) AtomicBool);

/// Longest text accepted in one paste.
const MAX_CHARS: usize = 20_000;

/// Turn dictating into other apps on or off. Turning it on asks macOS for
/// permission to send key presses; `true` means it is already granted.
#[tauri::command]
pub(crate) fn paste_mode_set(
    app: tauri::AppHandle<AppRuntime>,
    window: tauri::WebviewWindow<AppRuntime>,
    state: tauri::State<'_, PasteMode>,
    enabled: bool,
) -> Result<bool, String> {
    ensure_main_window(&app, &window)?;
    if !enabled {
        state.0.store(false, Ordering::SeqCst);
        return Ok(true);
    }
    let granted = request_permission();
    state.0.store(granted, Ordering::SeqCst);
    Ok(granted)
}

/// Pastes `text` into the focused field of the frontmost app, then restores
/// the clipboard.
#[tauri::command]
pub(crate) async fn paste_text_into_focused_app(
    app: tauri::AppHandle<AppRuntime>,
    window: tauri::WebviewWindow<AppRuntime>,
    state: tauri::State<'_, PasteMode>,
    text: String,
) -> Result<(), String> {
    ensure_main_window(&app, &window)?;
    if !state.0.load(Ordering::SeqCst) {
        return Err("dictating into other apps is off".into());
    }
    if text.trim().is_empty() || text.chars().count() > MAX_CHARS {
        return Err("nothing to paste, or too long".into());
    }
    tauri::async_runtime::spawn_blocking(move || paste(&text))
        .await
        .map_err(|error| format!("paste task failed: {error}"))?
}

fn ensure_main_window(
    app: &tauri::AppHandle<AppRuntime>,
    window: &tauri::WebviewWindow<AppRuntime>,
) -> Result<(), String> {
    if super::main_window::main_label(app).as_deref() != Some(window.label()) {
        return Err("only the main window can paste into other apps".into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn request_permission() -> bool {
    use objc2_core_graphics::{CGPreflightPostEventAccess, CGRequestPostEventAccess};
    CGPreflightPostEventAccess() || CGRequestPostEventAccess()
}

#[cfg(not(target_os = "macos"))]
fn request_permission() -> bool {
    false
}

#[cfg(target_os = "macos")]
fn paste(text: &str) -> Result<(), String> {
    use objc2_core_graphics::{
        CGEvent, CGEventFlags, CGEventSource, CGEventSourceStateID, CGEventTapLocation,
    };
    use std::time::Duration;

    /// Virtual key code of "v" on every Mac layout; Cmd+V is layout independent.
    const KEY_V: u16 = 9;

    if !objc2_core_graphics::CGPreflightPostEventAccess() {
        return Err("permission".into());
    }
    let mut clipboard =
        arboard::Clipboard::new().map_err(|error| format!("clipboard unavailable: {error}"))?;
    // Text, or nothing readable: an image or file on the clipboard stays put.
    let previous = match clipboard.get_text() {
        Ok(text) => Some(text),
        Err(arboard::Error::ContentNotAvailable) => return Err("clipboard-not-text".into()),
        Err(error) => return Err(format!("clipboard unreadable: {error}")),
    };
    clipboard
        .set_text(text.to_owned())
        .map_err(|error| format!("clipboard write failed: {error}"))?;

    let source = CGEventSource::new(CGEventSourceStateID::CombinedSessionState);
    let post = |down: bool| -> Result<(), String> {
        let event = CGEvent::new_keyboard_event(source.as_deref(), KEY_V, down)
            .ok_or("could not create the key event")?;
        CGEvent::set_flags(Some(&event), CGEventFlags::MaskCommand);
        CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
        Ok(())
    };
    let sent = post(true).and_then(|()| post(false));
    // Let the target app read the clipboard before it changes back.
    std::thread::sleep(Duration::from_millis(250));
    let restored = match previous {
        Some(previous) => clipboard.set_text(previous),
        None => clipboard.clear(),
    };
    sent?;
    restored.map_err(|error| format!("clipboard restore failed: {error}"))
}

#[cfg(not(target_os = "macos"))]
fn paste(_text: &str) -> Result<(), String> {
    Err("dictating into other apps is available on macOS only".into())
}
