//! The teleprompter's two native parts: a window that fills a chosen display,
//! and the Stream Deck Pedal.
//!
//! The window shows `teleprompter-screen.html`, from the same origin as the
//! app, which draws only what the teleprompter page sends it. The server
//! decides who gets scripts; nothing here reads or keeps one.

use std::{
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, AtomicU32, Ordering},
        mpsc,
    },
    thread::JoinHandle,
    time::{Duration, Instant},
};

use app_lib::{AppRuntime, window_state::TELEPROMPTER_SCREEN as SCREEN};
use objc2::MainThreadMarker;
use objc2_app_kit::{NSMainMenuWindowLevel, NSScreen, NSWindow};
use objc2_foundation::{NSNumber, NSString};
use serde::Serialize;
use stream_deck_pedal::{Elgato, Event, Status, follow};
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Url, Webview,
    WebviewUrl, WebviewWindowBuilder, Window, WindowEvent, webview::PageLoadEvent,
};

/// The only webview that may use these commands; the prompter window may close
/// itself.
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

/// A display as macOS gives it: its number, and its frame from the bottom left of the main
/// display, with y going up.
struct Frame {
    number: u32,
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
                id: frame.number.to_string(),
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

/// The system's number for a display (its `CGDirectDisplayID`), which stays
/// when displays are rearranged. 0, which macOS gives none, if it can't tell.
fn display_number(screen: &NSScreen) -> u32 {
    screen
        .deviceDescription()
        .objectForKey(&NSString::from_str("NSScreenNumber"))
        .and_then(|number| number.downcast::<NSNumber>().ok())
        .map_or(0, |number| number.unsignedIntValue())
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
                number: display_number(&screen),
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

/// The display the prompter window is on, and the pedal's watcher.
#[derive(Default)]
pub struct Teleprompter {
    /// Held while the window opens, moves or closes, so one finishes before
    /// the next starts.
    display: Mutex<Option<Display>>,
    watch: Mutex<Option<Watch>>,
    watches: AtomicU32,
}

struct Watch {
    id: u32,
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Closes the prompter window and waits until it is gone, so that the next one
/// can have its label. Not for the main thread, which does the closing.
fn close_screen(app: &AppHandle<AppRuntime>) -> CommandResult {
    let state = app.state::<Teleprompter>();
    let _changing = locked(&state.display);
    if let Some(window) = app.get_window(SCREEN) {
        window.destroy().map_err(|error| error.to_string())?;
    }
    let started = Instant::now();
    while app.get_window(SCREEN).is_some() {
        if started.elapsed() > Duration::from_secs(3) {
            return Err("the prompter window did not close".into());
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    Ok(())
}

/// Puts `window` over all of `display`.
fn cover(window: &Window<AppRuntime>, display: &Display) -> CommandResult {
    window
        .set_position(LogicalPosition::new(display.x, display.y))
        .and_then(|()| window.set_size(LogicalSize::new(display.width, display.height)))
        .map_err(|error| error.to_string())
}

/// What a change of the connected displays means for the prompter window.
#[derive(Debug, PartialEq)]
enum Change<'a> {
    None,
    /// Its display is somewhere else now, or another size.
    Moved(&'a Display),
    Unplugged,
}

fn change_of<'a>(used: &Display, displays: &'a [Display]) -> Change<'a> {
    let place = |display: &Display| (display.x, display.y, display.width, display.height);
    match displays.iter().find(|display| display.id == used.id) {
        None => Change::Unplugged,
        Some(now) if place(now) != place(used) => Change::Moved(now),
        Some(_) => Change::None,
    }
}

/// Keeps the prompter window on its display, and closes it once that is
/// unplugged: macOS moves it onto another one, where it would cover the app.
/// Ends with the window.
fn follow_display(app: &AppHandle<AppRuntime>) {
    let state = app.state::<Teleprompter>();
    loop {
        std::thread::sleep(Duration::from_secs(1));
        let used = {
            let mut display = locked(&state.display);
            if app.get_window(SCREEN).is_none() {
                *display = None;
            }
            match &*display {
                Some(used) => used.clone(),
                None => return,
            }
        };
        let Ok(displays) = on_main(app, read_displays) else {
            continue;
        };
        let change = change_of(&used, &displays);
        if change == Change::None {
            continue;
        }
        let mut display = locked(&state.display);
        // Not when it was opened on another display meanwhile.
        if display.as_ref() != Some(&used) {
            continue;
        }
        let done = match change {
            Change::None => Ok(()),
            Change::Moved(now) => {
                *display = Some(now.clone());
                app.get_window(SCREEN)
                    .map_or(Ok(()), |window| cover(&window, now))
            }
            Change::Unplugged => {
                drop(display);
                close_screen(app)
            }
        };
        if let Err(error) = done {
            tracing::warn!(%error, "the prompter window did not follow its display");
        }
    }
}

/// The displays to choose from.
#[tauri::command]
pub async fn quewd_teleprompter_displays(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult<Vec<Display>> {
    require_app(&caller)?;
    on_main(&app, read_displays)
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
    let state = app.state::<Teleprompter>();
    let mut used = locked(&state.display);
    if let Some(window) = app.get_window(SCREEN) {
        cover(&window, &display)?;
        *used = Some(display);
        return Ok(());
    }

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
        // The keyboard stays with the page that runs the prompter, unless the
        // window covers it: then Escape must reach the window.
        .focused(display.current)
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .build()
        .map_err(|error| error.to_string())?;
    let closed = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            report(&closed, ScreenEvent::ScreenClosed);
        }
    });
    // A thread that followed the window before this one is still there.
    if used.replace(display).is_none() {
        let followed = app.clone();
        std::thread::spawn(move || follow_display(&followed));
    }
    drop(used);
    // Not a macOS full screen: that would black out the other displays when
    // they share one space. The window covers the menu bar instead.
    on_main(&app, |_, app| {
        let window = app.get_window(SCREEN);
        if let Some(window) = window.as_ref().and_then(ns_window) {
            window.setLevel(NSMainMenuWindowLevel + 1);
        }
    })
}

/// Closes the prompter window, for the page or for Escape in the window itself.
#[tauri::command]
pub async fn quewd_teleprompter_close(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult {
    if caller.label() != SCREEN {
        require_app(&caller)?;
    }
    close_screen(&app)
}

/// Reads the pedal until the returned watch is released, taking over from the
/// watch before it.
#[tauri::command]
pub async fn quewd_teleprompter_pedal_watch(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
) -> CommandResult<u32> {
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
    let id = state.watches.fetch_add(1, Ordering::Relaxed);
    *watch = Some(Watch { id, stop, thread });
    Ok(id)
}

/// Lets other apps have the pedal again. With a `watch_id`, only if that watch
/// still has it: a page that closes late must not stop the next page's pedal.
fn release_pedal(app: &AppHandle<AppRuntime>, watch_id: Option<u32>) {
    if let Some(watch) = &*locked(&app.state::<Teleprompter>().watch)
        && watch_id.is_none_or(|id| id == watch.id)
    {
        watch.stop.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn quewd_teleprompter_pedal_release(
    app: AppHandle<AppRuntime>,
    caller: Webview<AppRuntime>,
    watch_id: u32,
) -> CommandResult {
    require_app(&caller)?;
    release_pedal(&app, Some(watch_id));
    Ok(())
}

/// Lets go of the pedal and closes the window when the app's page reloads: the
/// page that used them is gone and could not say so.
pub fn plugin() -> tauri::plugin::TauriPlugin<AppRuntime> {
    tauri::plugin::Builder::new("quewd-teleprompter")
        .setup(|app, _| {
            app.manage(Teleprompter::default());
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if webview.label() == MAIN && payload.event() == PageLoadEvent::Started {
                let app = webview.app_handle().clone();
                release_pedal(&app, None);
                // Off the main thread, which this callback is on.
                tauri::async_runtime::spawn_blocking(move || {
                    if let Err(error) = close_screen(&app) {
                        tracing::warn!(%error, "the prompter window outlived its page");
                    }
                });
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(number: u32, name: &str, [x, y, width, height]: [f64; 4]) -> Frame {
        Frame {
            number,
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
                frame(1, "Built-in", [0.0, 0.0, 1728.0, 1117.0]),
                frame(2, "Elgato Prompter XL", [1728.0, 37.0, 1920.0, 1080.0]),
                frame(3, "Above", [0.0, 1117.0, 1920.0, 1080.0]),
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
    fn the_window_follows_its_display_and_closes_without_it() {
        let place = [1728.0, 37.0, 1920.0, 1080.0];
        let laptop = || frame(1, "Built-in", [0.0, 0.0, 1728.0, 1117.0]);
        let before = displays_from(vec![laptop(), frame(2, "Prompter", place)], Some(0));
        let used = &before[1];

        // Quewd moving to another display says nothing about the prompter's.
        let same = displays_from(vec![laptop(), frame(2, "Prompter", place)], Some(1));
        assert_eq!(change_of(used, &same), Change::None);

        let left = [-1920.0, 37.0, 1920.0, 1080.0];
        let moved = displays_from(vec![laptop(), frame(2, "Prompter", left)], Some(0));
        assert_eq!(change_of(used, &moved), Change::Moved(&moved[1]));

        // Another display of the same model in the same place is not it.
        let other = displays_from(vec![laptop(), frame(3, "Prompter", place)], Some(0));
        assert_eq!(change_of(used, &other), Change::Unplugged);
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
