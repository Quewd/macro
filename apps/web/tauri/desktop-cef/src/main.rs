#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod browser;
#[cfg(target_os = "macos")]
mod browser_agent;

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
            commands: Some(browser::commands()),
            setup: Some(Box::new(|app| {
                if let Err(error) = app.handle().plugin(browser::close_tabs_on_reload()) {
                    tracing::warn!(%error, "browser tab cleanup is off");
                }
                browser_agent::start(app.handle());
            })),
        },
    );
    #[cfg(not(target_os = "macos"))]
    compile_error!("desktop-cef is the macOS build; other platforms build ../src-tauri");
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
    window
        .background_color(WINDOW_BACKGROUND)
        .on_desktop_capture_request(app_lib::screen_capture::take_screen_capture_grant)
        // A page whose server or network was down: bring it back once the
        // address answers again.
        .on_frame_event(move |event| {
            if let (true, FrameEventKind::NavigationFailed { url }) = (event.is_main, &event.kind) {
                app_lib::renderer_recovery::main_frame_failed(&label, url);
            }
        })
}
