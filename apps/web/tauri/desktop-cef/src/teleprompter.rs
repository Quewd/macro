//! The teleprompter's two native parts: a window that fills a chosen display,
//! and the Stream Deck Pedal.
//!
//! The window shows `teleprompter-screen.html`, from the same origin as the
//! app, which draws only what the teleprompter page sends it. The server
//! decides who gets scripts; nothing here reads or keeps one.

use std::{
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread::JoinHandle,
    time::Duration,
};

use app_lib::{AppRuntime, window_state::TELEPROMPTER_SCREEN as SCREEN};
use objc2::MainThreadMarker;
use objc2_app_kit::{NSMainMenuWindowLevel, NSScreen, NSWindow};
use serde::Serialize;
use stream_deck_pedal::{Elgato, Event, Status, follow};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, Url, Webview, WebviewUrl, WebviewWindowBuilder,
    Window, WindowEvent, webview::PageLoadEvent,
};

/// The only webview that may use these commands.
const MAIN: &str = "main";
/// What the teleprompter page follows the window and the pedal with.
const EVENT: &str = "quewd-teleprompter://event";

type CommandResult<T = ()> = Result<T, String>;

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum ScreenEvent {
    Status { status: &'static str },
    Press { key: u8 },
    ScreenClosed,
}

impl From<Event> for ScreenEvent {
    fn from(event: Event) -> Self {
        match event {
            Event::Press(key) => Self::Press { key },
            Event::Status(status) => Self::Status {
                status: match status {
                    Status::Missing => "missing",
                    Status::Busy => "busy",
                    Status::Denied => "denied",
                    Status::Connected => "connected",
                },
            },
        }
    }
}

fn report(app: &AppHandle<AppRuntime>, event: impl Into<ScreenEvent>) {
    let sent = app.emit_to(EventTarget::webview(MAIN), EVENT, event.into());
    if let Err(error) = sent {
        tracing::warn!(%error, "teleprompter event was not sent");
    }
}

fn require_app(caller: &Webview<AppRuntime>) -> CommandResult {
    if caller.label() == MAIN {
        Ok(())
    } else {
        Err("only the app may use the teleprompter".into())
    }
}

/// A display, in points from the top left of the main one.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Display {
    id: String,
    name: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    /// The display the Quewd window is on.
    current: bool,
}

/// A display's frame as macOS gives it: from the bottom left of the main
/// display, with y going up.
struct Frame {
    name: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Turns macOS's frames, the main display first, into [`Display`]s.
fn displays_from(frames: Vec<Frame>, current: Option<usize>) -> Vec<Display> {
    let main_height = frames.first().map_or(0.0, |frame| frame.height);
    frames
        .into_iter()
        .enumerate()
        .map(|(index, frame)| {
            let y = main_height - frame.y - frame.height;
            Display {
                // Two displays of one model differ only in where they are.
                id: format!("{}@{},{}", frame.name, frame.x, y),
                name: frame.name,
                x: frame.x,
                y,
                width: frame.width,
                height: frame.height,
                current: current == Some(index),
            }
        })
        .collect()
}

/// Runs `work` on the main thread, the only one that may ask AppKit.
fn on_main<T: Send + 'static>(
    app: &AppHandle<AppRuntime>,
    work: impl FnOnce(MainThreadMarker, &AppHandle<AppRuntime>) -> T + Send + 'static,
) -> CommandResult<T> {
    let (send, receive) = mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Some(main) = MainThreadMarker::new() {
            let _ = send.send(work(main, &handle));
        }
    })
    .map_err(|error| error.to_string())?;
    receive
        .recv_timeout(Duration::from_secs(5))
        .map_err(|error| error.to_string())
}

fn ns_window(window: &Window<AppRuntime>) -> Option<&NSWindow> {
    let pointer = window.ns_window().ok()?.cast::<NSWindow>();
    // SAFETY: Tauri answers with the live NSWindow behind `window`, which the
    // borrow keeps in use, and callers are on the main thread.
    unsafe { pointer.as_ref() }
}

fn read_displays(main: MainThreadMarker, app: &AppHandle<AppRuntime>) -> Vec<Display> {
    let screens = NSScreen::screens(main);
    // Not `get_webview_window`, which finds nothing while a browser tab is open.
    let app_screen = app
        .get_window(MAIN)
        .and_then(|window| ns_window(&window)?.screen());
    let current = app_screen.and_then(|screen| screens.iter().position(|other| other == screen));
    let frames = screens
        .iter()
        .map(|screen| {
            let frame = screen.frame();
            Frame {
                name: screen.localizedName().to_string(),
                x: frame.origin.x,
                y: frame.origin.y,
                width: frame.size.width,
                height: frame.size.height,
            }
        })
        .collect();
    displays_from(frames, current)
}

/// The display the prompter window was opened on, and the pedal's watcher.
#[derive(Default)]
pub struct Teleprompter {
    display: Mutex<Option<String>>,
    watch: Mutex<Option<Watch>>,
}

struct Watch {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn close_screen(app: &AppHandle<AppRuntime>) -> CommandResult {
    *locked(&app.state::<Teleprompter>().display) = None;
    match app.get_webview_window(SCREEN) {
        Some(window) => window.destroy().map_err(|error| error.to_string()),
        None => Ok(()),
    }
}

/// The displays to choose from. Also closes the prompter window when its
/// display was unplugged: macOS moves it onto another one, where it would
/// cover the app.
#[tauri::command]
pub async fn quewd_teleprompter_displays(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult<Vec<Display>> {
    require_app(&caller)?;
    let displays = on_main(&app, read_displays)?;
    let used = locked(&app.state::<Teleprompter>().display).clone();
    if used.is_some_and(|id| displays.iter().all(|display| display.id != id)) {
        close_screen(&app)?;
    }
    Ok(displays)
}

/// The prompter page next to the app's own page, whichever server it is on.
fn screen_url(app_page: &Url) -> CommandResult<Url> {
    let path = if app_page.path().starts_with("/app") {
        "/app/teleprompter-screen.html"
    } else {
        "/teleprompter-screen.html"
    };
    app_page.join(path).map_err(|error| error.to_string())
}

/// Fills display `display_id` with the prompter window, moving it there when
/// it is already open.
#[tauri::command]
pub async fn quewd_teleprompter_open(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    display_id: String,
) -> CommandResult {
    require_app(&caller)?;
    let display = on_main(&app, read_displays)?
        .into_iter()
        .find(|display| display.id == display_id)
        .ok_or("that display is not connected")?;
    close_screen(&app)?;

    let page = screen_url(&caller.url().map_err(|error| error.to_string())?)?;
    let url = if matches!(page.scheme(), "http" | "https") {
        WebviewUrl::External(page)
    } else {
        WebviewUrl::CustomProtocol(page)
    };
    let window = WebviewWindowBuilder::new(&app, SCREEN, url)
        .title("Teleprompter")
        .position(display.x, display.y)
        .inner_size(display.width, display.height)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        // The keyboard stays with the page that runs the prompter.
        .focused(false)
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .build()
        .map_err(|error| error.to_string())?;
    let closed = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            report(&closed, ScreenEvent::ScreenClosed);
        }
    });
    *locked(&app.state::<Teleprompter>().display) = Some(display.id);
    // Not a macOS full screen: that would black out the other displays when
    // they share one space. The window covers the menu bar instead.
    on_main(&app, |_, app| {
        let window = app.get_window(SCREEN);
        if let Some(window) = window.as_ref().and_then(ns_window) {
            window.setLevel(NSMainMenuWindowLevel + 1);
        }
    })
}

#[tauri::command]
pub async fn quewd_teleprompter_close(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult {
    require_app(&caller)?;
    close_screen(&app)
}

/// Reads the pedal until it is released, taking over from a watch that a
/// reloaded page left behind.
#[tauri::command]
pub async fn quewd_teleprompter_pedal_watch(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult {
    require_app(&caller)?;
    let state = app.state::<Teleprompter>();
    let mut watch = locked(&state.watch);
    let previous = watch.take();
    if let Some(previous) = &previous {
        previous.stop.store(true, Ordering::Relaxed);
    }
    let stop = Arc::new(AtomicBool::new(false));
    let stopped = Arc::clone(&stop);
    let events = app.clone();
    let thread = std::thread::Builder::new()
        .name("stream-deck-pedal".into())
        .spawn(move || {
            // The pedal has one reader: wait until the last one let go.
            if let Some(previous) = previous {
                let _ = previous.thread.join();
            }
            follow(
                Elgato::default(),
                |pause| {
                    std::thread::sleep(pause);
                    !stopped.load(Ordering::Relaxed)
                },
                |event| report(&events, event),
            );
        })
        .map_err(|error| error.to_string())?;
    *watch = Some(Watch { stop, thread });
    Ok(())
}

/// Lets other apps have the pedal again.
fn release_pedal(app: &AppHandle<AppRuntime>) {
    if let Some(watch) = &*locked(&app.state::<Teleprompter>().watch) {
        watch.stop.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn quewd_teleprompter_pedal_release(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult {
    require_app(&caller)?;
    release_pedal(&app);
    Ok(())
}

/// Lets go of the pedal when the app's page reloads: the page that watched it
/// is gone and could not say so.
pub fn plugin() -> tauri::plugin::TauriPlugin<AppRuntime> {
    tauri::plugin::Builder::new("quewd-teleprompter")
        .setup(|app, _| {
            app.manage(Teleprompter::default());
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if webview.label() == MAIN && payload.event() == PageLoadEvent::Started {
                release_pedal(webview.app_handle());
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(name: &str, x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame {
            name: name.into(),
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn places_displays_from_the_top_left() {
        let displays = displays_from(
            vec![
                frame("Built-in", 0.0, 0.0, 1728.0, 1117.0),
                frame("Elgato Prompter XL", 1728.0, 37.0, 1920.0, 1080.0),
                frame("Above", 0.0, 1117.0, 1920.0, 1080.0),
            ],
            Some(0),
        );
        let places: Vec<_> = displays.iter().map(|d| (d.x, d.y, d.current)).collect();
        assert_eq!(
            places,
            [
                (0.0, 0.0, true),
                (1728.0, 0.0, false),
                (0.0, -1080.0, false)
            ]
        );
    }

    #[test]
    fn tells_two_displays_of_one_model_apart() {
        let displays = displays_from(
            vec![
                frame("Same", 0.0, 0.0, 1920.0, 1080.0),
                frame("Same", 1920.0, 0.0, 1920.0, 1080.0),
            ],
            None,
        );
        assert_ne!(displays[0].id, displays[1].id);
    }

    #[test]
    fn the_prompter_page_comes_from_where_the_app_does() {
        let page = |url: &str| screen_url(&Url::parse(url).unwrap()).unwrap().to_string();
        assert_eq!(
            page("https://example.com/app/teleprompter?x=1"),
            "https://example.com/app/teleprompter-screen.html"
        );
        assert_eq!(
            page("tauri://localhost/app/teleprompter"),
            "tauri://localhost/app/teleprompter-screen.html"
        );
        assert_eq!(
            page("http://localhost:3000/teleprompter"),
            "http://localhost:3000/teleprompter-screen.html"
        );
    }

    #[test]
    fn events_have_the_shape_the_page_reads() {
        let json = |event: ScreenEvent| serde_json::to_string(&event).unwrap();
        assert_eq!(json(Event::Press(2).into()), r#"{"type":"press","key":2}"#);
        assert_eq!(
            json(Event::Status(Status::Busy).into()),
            r#"{"type":"status","status":"busy"}"#
        );
        assert_eq!(
            json(ScreenEvent::ScreenClosed),
            r#"{"type":"screenClosed"}"#
        );
    }
}
