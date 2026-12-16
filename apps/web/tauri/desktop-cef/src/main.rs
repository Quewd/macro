#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod browser;
#[cfg(target_os = "macos")]
mod browser_agent;
#[cfg(target_os = "macos")]
mod media_permission;
#[cfg(target_os = "macos")]
mod teleprompter;

// CEF re-launches this binary for its renderer, GPU, and utility processes;
// the entry point runs those and returns before the app starts.
#[cfg_attr(target_os = "macos", tauri_runtime_cef::cef_entry_point)]
fn main() {
    // Chromium keeps its cookie key in a "Chromium Safe Storage" keychain item
    // whose ACL macOS checks against the code signature, so the system store
    // asks for keychain access on launch. Sign-in lives in the native HTTP
    // cookie jar, not Chromium's, so the mock keychain protects nothing less.
    #[cfg(target_os = "macos")]
    app_lib::run_with_extensions(
        tauri::Builder::default().runtime(
            tauri_runtime_cef::Cef::default()
                .secret_storage(tauri_runtime_cef::SecretStorage::Mock),
        ),
        configure_window,
        app_lib::Extensions {
            commands: Some(commands()),
            setup: Some(Box::new(|app| {
                if let Err(error) = app.handle().plugin(browser::close_tabs_on_reload()) {
                    tracing::warn!(%error, "browser tab cleanup is off");
                }
                if let Err(error) = app.handle().plugin(teleprompter::plugin()) {
                    tracing::warn!(%error, "the teleprompter's window and pedal are off");
                }
                browser_agent::start(app.handle());
            })),
            force_reload: Some(force_reload),
        },
    );
    #[cfg(not(target_os = "macos"))]
    compile_error!("desktop-cef is the macOS build; other platforms build ../src-tauri");
}

/// The command names [`commands`] answers.
#[cfg(target_os = "macos")]
const COMMANDS: &[&str] = &[
    "quewd_browser_available",
    "quewd_browser_open",
    "quewd_browser_place",
    "quewd_browser_navigate",
    "quewd_browser_action",
    "quewd_browser_close",
    "quewd_browser_capture",
    "quewd_teleprompter_displays",
    "quewd_teleprompter_open",
    "quewd_teleprompter_close",
    "quewd_teleprompter_pedal_watch",
    "quewd_teleprompter_pedal_release",
    "quewd_media_access",
];

/// This build's own commands, for `app_lib::run_with_extensions`.
#[cfg(target_os = "macos")]
fn commands() -> app_lib::ExtraCommands {
    use browser::*;
    use media_permission::*;
    use teleprompter::*;
    app_lib::ExtraCommands {
        names: COMMANDS,
        handler: Box::new(tauri::generate_handler![
            quewd_browser_available,
            quewd_browser_open,
            quewd_browser_place,
            quewd_browser_navigate,
            quewd_browser_action,
            quewd_browser_close,
            quewd_browser_capture,
            quewd_teleprompter_displays,
            quewd_teleprompter_open,
            quewd_teleprompter_close,
            quewd_teleprompter_pedal_watch,
            quewd_teleprompter_pedal_release,
            quewd_media_access,
        ]),
    }
}

/// View > Force Reload: asks Chromium to reload the page and refetch every
/// file instead of using its cache, as Shift+Cmd+R does in Chrome.
#[cfg(target_os = "macos")]
fn force_reload(window: &tauri::WebviewWindow<app_lib::AppRuntime>) -> Result<(), String> {
    use tauri_runtime_cef::{WebviewCefExt, allocate_devtools_message_id};
    let id = allocate_devtools_message_id().map_err(|error| error.to_string())?;
    let message =
        format!(r#"{{"id":{id},"method":"Page.reload","params":{{"ignoreCache":true}}}}"#);
    window
        .send_dev_tools_message(message.as_bytes())
        .map_err(|error| error.to_string())
}

/// The dark page colour (`--bs-page` in index.html), painted natively so a new
/// window never flashes white before the boot shell draws. The config sets the
/// same `backgroundColor`; this covers a runtime that ignores the config value.
#[cfg(target_os = "macos")]
const WINDOW_BACKGROUND: tauri::window::Color = tauri::window::Color(11, 11, 15, 255);

/// Alloy style has no screen picker, so screen sharing is granted only after
/// the user picks a source in the app's own picker.
#[cfg(target_os = "macos")]
fn configure_window<'a>(
    window: tauri::WebviewWindowBuilder<
        'a,
        app_lib::AppRuntime,
        tauri::AppHandle<app_lib::AppRuntime>,
    >,
    label: &str,
) -> tauri::WebviewWindowBuilder<'a, app_lib::AppRuntime, tauri::AppHandle<app_lib::AppRuntime>> {
    use tauri_runtime_cef::{FrameEventKind, WebviewWindowBuilderCefExt};
    let label = label.to_owned();
    // Microphone and camera: the app's own origins only, after macOS agrees
    // (src/media_permission.rs).
    let main_frame = media_permission::MainFrameUrl::default();
    let tracked = main_frame.clone();
    window
        .background_color(WINDOW_BACKGROUND)
        .initialization_script(media_permission::PAGE_SCRIPT)
        .initialization_script_for_all_frames(include_str!("frame_guard.js"))
        .on_permission_request(move |_, kind| main_frame.decide(kind))
        .on_desktop_capture_request(app_lib::screen_capture::take_screen_capture_grant)
        .on_frame_event(move |event| {
            if !event.is_main {
                return;
            }
            match &event.kind {
                FrameEventKind::DocumentCommitted { url }
                | FrameEventKind::AddressChanged { url } => tracked.set(url),
                // A page whose server or network was down: bring it back once
                // the address answers again.
                FrameEventKind::NavigationFailed { url } => {
                    app_lib::renderer_recovery::main_frame_failed(&label, url);
                }
                _ => {}
            }
        })
}
