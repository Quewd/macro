//! Who may use the microphone and the camera.
//!
//! On macOS the CEF runtime always builds Alloy-style browsers, and an Alloy
//! browser with no permission handler grants every `getUserMedia()` call, from
//! any page, without asking macOS first. Two things go wrong with that:
//!
//! - Pages in the in-app browser (the open web) get the microphone and camera
//!   unasked.
//! - Chromium captures from a helper process, and the macOS privacy prompt is
//!   only reliable when the app's own process asks `AVCaptureDevice` first, as
//!   Chrome does. Alloy never does, so a Quewd launched from Finder or the Dock
//!   (macOS attributes a Terminal launch to Terminal) is never asked about,
//!   and the page finds no usable microphone.
//!
//! So app windows answer for themselves: the microphone and camera are allowed
//! only while the main frame is on one of the app's own origins
//! ([`is_app_origin`]) and macOS has granted that device to Quewd. The runtime
//! wants that answer at once, so before the first capture the page waits for
//! macOS's own prompt ([`PAGE_SCRIPT`], [`quewd_media_access`]). A request that
//! comes without waiting asks macOS too and is refused for now. Browser tabs
//! are always refused ([`browser_tab_decision`]).
//!
//! The decision is pure ([`app_window_decision`]) so it is tested without CEF.

use std::sync::{Arc, Mutex};

use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Url, Webview};

/// Makes the page's captures wait for the macOS prompt. App windows only.
pub const PAGE_SCRIPT: &str = include_str!("media_access.js");

/// The devices macOS has not been asked about yet, of those a page wants.
fn unanswered(audio: bool, video: bool, os_access: impl Fn(Device) -> OsAccess) -> Vec<Device> {
    [(audio, Device::Microphone), (video, Device::Camera)]
        .into_iter()
        .filter(|&(wanted, device)| wanted && os_access(device) == OsAccess::NotDetermined)
        .map(|(_, device)| device)
        .collect()
}

/// Shows the macOS prompt for each device the page wants and macOS has not
/// been asked about, and returns once the person has answered. The capture
/// that follows reports a refusal.
#[tauri::command]
pub async fn quewd_media_access(
    caller: Webview<app_lib::AppRuntime>,
    audio: bool,
    video: bool,
) -> Result<(), String> {
    if navigation_plugin::is_browser_webview(caller.label()) {
        return Err("only the app may use the microphone and camera".into());
    }
    for device in unanswered(audio, video, macos::access) {
        // An error means macOS could not be asked; the capture then fails.
        let _ = macos::request_access(device).await;
    }
    Ok(())
}

/// The app's own origins: the bundled app (`tauri://localhost`,
/// `http(s)://tauri.localhost`), the dev server (`http://localhost:3000`-`3009`,
/// the same ports as `ALLOWED_DOMAINS` in `../src-tauri/src/lib.rs`), and the
/// hosted app.
pub fn is_app_origin(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    match url.scheme() {
        "tauri" => host == "localhost",
        "http" | "https" if host == "tauri.localhost" => true,
        "http" if host == "localhost" => matches!(url.port(), Some(3000..=3009)),
        "https" => matches!(host, "quewd.com" | "app.quewd.com") && url.port().is_none(),
        _ => false,
    }
}

/// What macOS says about Quewd and one capture device.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OsAccess {
    /// The user allowed it.
    Authorized,
    /// Never asked: asking shows the system prompt.
    NotDetermined,
    /// The user refused it in the prompt or in System Settings.
    Denied,
    /// A device policy forbids it.
    Restricted,
    /// The status could not be read; capture decides.
    Unknown,
}

/// The capture devices this module answers for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Device {
    Microphone,
    Camera,
}

impl Device {
    fn of(kind: PermissionKind) -> Option<Self> {
        match kind {
            PermissionKind::Microphone => Some(Self::Microphone),
            PermissionKind::Camera => Some(Self::Camera),
            _ => None,
        }
    }
}

/// What to do about one request from an app window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decision {
    /// Not a microphone or camera request: the runtime's default handling.
    NotOurs,
    Allow,
    /// Refuse, and show the macOS prompt so the next attempt can succeed.
    AskMacOs(Device),
    Deny,
}

impl Decision {
    pub fn response(self) -> PermissionResponse {
        match self {
            Self::NotOurs => PermissionResponse::Default,
            Self::Allow => PermissionResponse::Allow,
            Self::AskMacOs(_) | Self::Deny => PermissionResponse::Deny,
        }
    }
}

/// An app window's answer, given its main frame's URL (`None` before the
/// first document commits) and what macOS says about the device.
pub fn app_window_decision(
    main_frame: Option<&Url>,
    kind: PermissionKind,
    os_access: impl FnOnce(Device) -> OsAccess,
) -> Decision {
    let Some(device) = Device::of(kind) else {
        return Decision::NotOurs;
    };
    if !main_frame.is_some_and(is_app_origin) {
        return Decision::Deny;
    }
    match os_access(device) {
        OsAccess::Authorized | OsAccess::Unknown => Decision::Allow,
        OsAccess::NotDetermined => Decision::AskMacOs(device),
        OsAccess::Denied | OsAccess::Restricted => Decision::Deny,
    }
}

/// A browser tab shows the open web: it never gets the microphone or camera.
pub fn browser_tab_decision(kind: PermissionKind) -> PermissionResponse {
    match Device::of(kind) {
        Some(_) => PermissionResponse::Deny,
        None => PermissionResponse::Default,
    }
}

/// The URL of an app window's main frame, kept current from its frame events.
/// Read in the permission handler instead of `Webview::url()`, which waits on
/// the UI thread the handler already runs on.
#[derive(Clone, Default)]
pub struct MainFrameUrl(Arc<Mutex<Option<Url>>>);

impl MainFrameUrl {
    pub fn set(&self, url: &Url) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(url.clone());
    }

    /// Answers one request from the window this URL belongs to.
    pub fn decide(&self, kind: PermissionKind) -> PermissionResponse {
        let url = self.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let decision = app_window_decision(url.as_ref(), kind, macos::access);
        if let Decision::AskMacOs(device) = decision {
            // The answer is for the page's next attempt.
            drop(macos::request_access(device));
        }
        if decision != Decision::NotOurs {
            tracing::info!(
                ?kind,
                ?decision,
                origin = url.as_ref().map(|u| u.origin().ascii_serialization()),
                "media permission"
            );
        }
        decision.response()
    }
}

#[cfg(target_os = "macos")]
mod macos {
    //! `AVCaptureDevice` authorization, asked from the app's own process.

    use std::sync::Mutex;

    use super::{Device, OsAccess};
    use block2::RcBlock;
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, Bool};
    use objc2_foundation::NSString;
    use tokio::sync::oneshot;

    #[link(name = "AVFoundation", kind = "framework")]
    unsafe extern "C" {
        static AVMediaTypeAudio: &'static NSString;
        static AVMediaTypeVideo: &'static NSString;
    }

    fn media_type(device: Device) -> &'static NSString {
        // SAFETY: AVFoundation's constant strings, linked above.
        unsafe {
            match device {
                Device::Microphone => AVMediaTypeAudio,
                Device::Camera => AVMediaTypeVideo,
            }
        }
    }

    fn capture_device() -> Option<&'static AnyClass> {
        AnyClass::get(c"AVCaptureDevice")
    }

    /// `+[AVCaptureDevice authorizationStatusForMediaType:]`.
    pub fn access(device: Device) -> OsAccess {
        let Some(class) = capture_device() else {
            return OsAccess::Unknown;
        };
        // SAFETY: a class method taking an AVMediaType and returning an
        // AVAuthorizationStatus (NSInteger); safe on any thread.
        let status: isize =
            unsafe { msg_send![class, authorizationStatusForMediaType: media_type(device)] };
        status_from_raw(status)
    }

    pub(super) fn status_from_raw(status: isize) -> OsAccess {
        match status {
            0 => OsAccess::NotDetermined,
            1 => OsAccess::Restricted,
            2 => OsAccess::Denied,
            3 => OsAccess::Authorized,
            _ => OsAccess::Unknown,
        }
    }

    /// `+[AVCaptureDevice requestAccessForMediaType:completionHandler:]`:
    /// shows the system prompt once; macOS remembers the answer. The receiver
    /// gets it when the person has answered.
    pub fn request_access(device: Device) -> oneshot::Receiver<bool> {
        let (answer, answered) = oneshot::channel();
        let Some(class) = capture_device() else {
            return answered;
        };
        let answer = Mutex::new(Some(answer));
        let done = RcBlock::new(move |granted: Bool| {
            if let Some(answer) = answer.lock().unwrap_or_else(|e| e.into_inner()).take() {
                let _ = answer.send(granted.as_bool());
            }
            tracing::info!(
                ?device,
                granted = granted.as_bool(),
                "macOS media access answered"
            );
        });
        // SAFETY: a class method taking an AVMediaType and a `void (^)(BOOL)`
        // block, which AVFoundation copies and calls once on its own queue.
        let () = unsafe {
            msg_send![class, requestAccessForMediaType: media_type(device), completionHandler: &*done]
        };
        answered
    }
}

#[cfg(not(target_os = "macos"))]
mod macos {
    use super::{Device, OsAccess};

    pub fn access(_: Device) -> OsAccess {
        OsAccess::Unknown
    }

    pub async fn request_access(_: Device) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn macos_is_asked_only_about_wanted_devices_it_has_not_answered() {
        let never_asked = |_| OsAccess::NotDetermined;
        assert_eq!(unanswered(true, false, never_asked), [Device::Microphone]);
        assert_eq!(
            unanswered(true, true, never_asked),
            [Device::Microphone, Device::Camera]
        );
        assert_eq!(unanswered(false, false, never_asked), []);
        for answered in [OsAccess::Authorized, OsAccess::Denied, OsAccess::Restricted] {
            assert_eq!(unanswered(true, true, |_| answered), []);
        }
    }

    #[test]
    fn app_origins_are_the_app_and_its_dev_servers() {
        for allowed in [
            "tauri://localhost/index.html",
            "tauri://localhost/#/app/mail",
            "http://tauri.localhost/app",
            "https://tauri.localhost/app",
            "http://localhost:3000/app",
            "http://localhost:3009/app/channels",
            "https://app.quewd.com/app",
            "https://quewd.com/app/#/home",
        ] {
            assert!(is_app_origin(&url(allowed)), "{allowed} should be allowed");
        }
    }

    #[test]
    fn other_origins_are_not_the_app() {
        for refused in [
            "https://example.com/",
            "https://quewd.com.evil.com/",
            "http://quewd.com/app/",
            "https://quewd.com:8443/app/",
            "https://v2.quewd.com/app/",
            "https://evil.com/?next=https://app.quewd.com",
            "https://app.quewd.com.evil.com/",
            "https://evilapp.quewd.com/",
            "http://app.quewd.com/",
            "https://app.quewd.com:8443/",
            "http://localhost:8080/",
            "http://localhost/",
            "https://localhost:3009/",
            "http://127.0.0.1:3009/",
            "tauri://evil/",
            "file:///Users/someone/index.html",
            "data:text/html,hi",
            "about:blank",
        ] {
            assert!(!is_app_origin(&url(refused)), "{refused} should be refused");
        }
    }

    #[test]
    fn app_window_allows_the_microphone_once_macos_has() {
        let app = url("http://localhost:3009/app");
        for kind in [PermissionKind::Microphone, PermissionKind::Camera] {
            assert_eq!(
                app_window_decision(Some(&app), kind, |_| OsAccess::Authorized),
                Decision::Allow
            );
        }
        assert_eq!(
            app_window_decision(Some(&app), PermissionKind::Microphone, |_| {
                OsAccess::Authorized
            })
            .response(),
            PermissionResponse::Allow
        );
    }

    #[test]
    fn first_use_asks_macos_for_that_device() {
        let app = url("tauri://localhost/index.html");
        assert_eq!(
            app_window_decision(Some(&app), PermissionKind::Microphone, |_| {
                OsAccess::NotDetermined
            }),
            Decision::AskMacOs(Device::Microphone)
        );
        assert_eq!(
            app_window_decision(Some(&app), PermissionKind::Camera, |_| {
                OsAccess::NotDetermined
            }),
            Decision::AskMacOs(Device::Camera)
        );
    }

    #[test]
    fn macos_refusal_is_a_refusal() {
        let app = url("https://app.quewd.com/app");
        for os in [OsAccess::Denied, OsAccess::Restricted] {
            assert_eq!(
                app_window_decision(Some(&app), PermissionKind::Microphone, |_| os),
                Decision::Deny
            );
        }
    }

    #[test]
    fn foreign_or_unknown_main_frame_is_refused_without_asking_macos() {
        let foreign = url("https://example.com/");
        for frame in [Some(&foreign), None] {
            let decision = app_window_decision(frame, PermissionKind::Microphone, |_| {
                panic!("macOS must not be asked for a page that is not the app")
            });
            assert_eq!(decision, Decision::Deny);
            assert_eq!(decision.response(), PermissionResponse::Deny);
        }
    }

    #[test]
    fn other_permissions_keep_the_default_handling() {
        let app = url("http://localhost:3009/app");
        for kind in [
            PermissionKind::DisplayCapture,
            PermissionKind::Notifications,
            PermissionKind::ClipboardRead,
            PermissionKind::Geolocation,
        ] {
            let decision = app_window_decision(Some(&app), kind, |_| unreachable!());
            assert_eq!(decision.response(), PermissionResponse::Default);
        }
    }

    #[test]
    fn browser_tabs_never_get_the_microphone_or_camera() {
        assert_eq!(
            browser_tab_decision(PermissionKind::Microphone),
            PermissionResponse::Deny
        );
        assert_eq!(
            browser_tab_decision(PermissionKind::Camera),
            PermissionResponse::Deny
        );
        assert_eq!(
            browser_tab_decision(PermissionKind::Notifications),
            PermissionResponse::Default
        );
    }

    #[test]
    fn main_frame_url_follows_navigation() {
        let frame = MainFrameUrl::default();
        assert!(frame.0.lock().unwrap().is_none());
        frame.set(&url("http://localhost:3009/app"));
        frame.set(&url("https://example.com/"));
        assert_eq!(
            frame.0.lock().unwrap().as_ref().map(Url::as_str),
            Some("https://example.com/")
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn avfoundation_statuses_map_to_access() {
        use super::macos::status_from_raw;
        assert_eq!(status_from_raw(0), OsAccess::NotDetermined);
        assert_eq!(status_from_raw(1), OsAccess::Restricted);
        assert_eq!(status_from_raw(2), OsAccess::Denied);
        assert_eq!(status_from_raw(3), OsAccess::Authorized);
        assert_eq!(status_from_raw(7), OsAccess::Unknown);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn avfoundation_status_is_readable() {
        // Reads only; never prompts.
        let status = super::macos::access(Device::Microphone);
        assert_ne!(
            status,
            OsAccess::Unknown,
            "AVCaptureDevice must be reachable"
        );
    }
}
