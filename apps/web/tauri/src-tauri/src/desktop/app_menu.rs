//! The macOS app menu: Quewd's commands in the places a Mac app keeps them
//! (Settings and Check for Updates under the app menu; New Chat and New Tab
//! under File; Reload, Toggle Sidebar, Back/Forward and zoom under View;
//! Keyboard Shortcuts and Quewd Help under Help), and Cmd+W closes the active
//! tab instead of the window.
//!
//! A menu accelerator takes the key before the page sees it, so every command
//! the page carries out is sent to the focused window as
//! `desktop-menu-command` with its id (see [`MenuCommand`]); the frontend
//! (`apps/web/src/components/app/desktop-menu-commands.ts`) runs the same
//! action as the page's own hotkey. Reload is done natively, so it works even
//! when the page is stuck, and Quewd Help opens quewd.com in the browser.
//!
//! Tauri's default menu binds Cmd+W to a native Close Window item, and the menu
//! claims the key before the page's hotkeys see it, so Cmd+W quit the app
//! instead of closing a desktop tab. File > Close Tab takes Cmd+W and forwards
//! it to the focused window's frontend (`useCloseTabShortcut` in
//! `apps/web/src/components/app/tab-layout/close-tab-shortcut.ts`), which closes
//! the active tab, or the window when no other tab is open. Window > Close
//! Window keeps a way to close the window from the menu, without a shortcut.
//! The title bar's close button does not go through the menu.

use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use tauri::menu::{
    AboutMetadata, HELP_SUBMENU_ID, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, EventTarget, Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

use crate::AppRuntime;

/// The event the frontend listens for; keep in sync with `CLOSE_TAB_EVENT` in
/// `close-tab-shortcut.ts`.
const CLOSE_TAB_EVENT: &str = "desktop-close-tab";
const CLOSE_TAB_ID: &str = "close_tab";
const CLOSE_WINDOW_ID: &str = "close_window";
/// The event carrying a [`MenuCommand`] to the frontend; keep in sync with
/// `DESKTOP_MENU_COMMAND_EVENT` in `desktop-menu-commands.ts`.
pub(crate) const MENU_COMMAND_EVENT: &str = "desktop-menu-command";
const RELOAD_ID: &str = "reload";
const HELP_ID: &str = "quewd_help";
const HELP_URL: &str = "https://quewd.com";
const WEBSITE_LABEL: &str = "quewd.com";

/// The menu items the frontend carries out. The id doubles as the menu item
/// id and as the `id` field of the `desktop-menu-command` payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MenuCommand {
    Settings,
    CheckUpdates,
    NewChat,
    NewTab,
    ToggleSidebar,
    Back,
    Forward,
    ZoomReset,
    ZoomIn,
    ZoomOut,
    Shortcuts,
}

impl MenuCommand {
    pub(crate) const ALL: [MenuCommand; 11] = [
        MenuCommand::Settings,
        MenuCommand::CheckUpdates,
        MenuCommand::NewChat,
        MenuCommand::NewTab,
        MenuCommand::ToggleSidebar,
        MenuCommand::Back,
        MenuCommand::Forward,
        MenuCommand::ZoomReset,
        MenuCommand::ZoomIn,
        MenuCommand::ZoomOut,
        MenuCommand::Shortcuts,
    ];

    pub(crate) fn id(self) -> &'static str {
        match self {
            MenuCommand::Settings => "settings",
            MenuCommand::CheckUpdates => "check-updates",
            MenuCommand::NewChat => "new-chat",
            MenuCommand::NewTab => "new-tab",
            MenuCommand::ToggleSidebar => "toggle-sidebar",
            MenuCommand::Back => "back",
            MenuCommand::Forward => "forward",
            MenuCommand::ZoomReset => "zoom-reset",
            MenuCommand::ZoomIn => "zoom-in",
            MenuCommand::ZoomOut => "zoom-out",
            MenuCommand::Shortcuts => "shortcuts",
        }
    }

    pub(crate) fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|command| command.id() == id)
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            MenuCommand::Settings => "Settings…",
            MenuCommand::CheckUpdates => "Check for Updates…",
            MenuCommand::NewChat => "New Chat",
            MenuCommand::NewTab => "New Tab",
            MenuCommand::ToggleSidebar => "Toggle Sidebar",
            MenuCommand::Back => "Back",
            MenuCommand::Forward => "Forward",
            MenuCommand::ZoomReset => "Actual Size",
            MenuCommand::ZoomIn => "Zoom In",
            MenuCommand::ZoomOut => "Zoom Out",
            MenuCommand::Shortcuts => "Keyboard Shortcuts",
        }
    }

    pub(crate) fn accelerator(self) -> Option<&'static str> {
        match self {
            MenuCommand::Settings => Some("CmdOrCtrl+,"),
            MenuCommand::CheckUpdates => None,
            MenuCommand::NewChat => Some("CmdOrCtrl+N"),
            MenuCommand::NewTab => Some("CmdOrCtrl+T"),
            MenuCommand::ToggleSidebar => Some("CmdOrCtrl+."),
            MenuCommand::Back => Some("CmdOrCtrl+["),
            MenuCommand::Forward => Some("CmdOrCtrl+]"),
            MenuCommand::ZoomReset => Some("CmdOrCtrl+0"),
            MenuCommand::ZoomIn => Some("CmdOrCtrl+="),
            MenuCommand::ZoomOut => Some("CmdOrCtrl+-"),
            // Shift+/ is the page's own shortcut for this dialog.
            MenuCommand::Shortcuts => None,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
struct MenuCommandPayload {
    id: &'static str,
}

fn command_item(
    app: &AppHandle<AppRuntime>,
    command: MenuCommand,
) -> tauri::Result<MenuItem<AppRuntime>> {
    MenuItem::with_id(
        app,
        command.id(),
        command.label(),
        true,
        command.accelerator(),
    )
}

/// Replaces Tauri's default menu with this one and handles its items. Installed
/// at setup from the desktop tree, so the shared `lib.rs` that mobile builds
/// compile stays untouched.
pub(crate) fn install(app: &AppHandle<AppRuntime>) -> tauri::Result<()> {
    app.set_menu(build(app)?)?;
    app.on_menu_event(on_menu_event);
    Ok(())
}

/// Builds the app menu, mirroring `tauri::menu::Menu::default` on macOS.
fn build(app: &AppHandle<AppRuntime>) -> tauri::Result<Menu<AppRuntime>> {
    let package = app.package_info();
    let config = app.config();
    let about = AboutMetadata {
        name: Some(package.name.clone()),
        version: Some(package.version.to_string()),
        short_version: Some(crate::embedded_bundle_build().to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config
            .bundle
            .publisher
            .clone()
            .map(|publisher| vec![publisher]),
        website: Some(HELP_URL.to_owned()),
        website_label: Some(WEBSITE_LABEL.to_owned()),
        ..Default::default()
    };

    let app_menu = Submenu::with_items(
        app,
        package.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &command_item(app, MenuCommand::CheckUpdates)?,
            &PredefinedMenuItem::separator(app)?,
            &command_item(app, MenuCommand::Settings)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;

    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &command_item(app, MenuCommand::NewChat)?,
            &command_item(app, MenuCommand::NewTab)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, CLOSE_TAB_ID, "Close Tab", true, Some("CmdOrCtrl+W"))?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &MenuItem::with_id(app, RELOAD_ID, "Reload", true, Some("CmdOrCtrl+R"))?,
            &PredefinedMenuItem::separator(app)?,
            &command_item(app, MenuCommand::ToggleSidebar)?,
            &PredefinedMenuItem::separator(app)?,
            &command_item(app, MenuCommand::Back)?,
            &command_item(app, MenuCommand::Forward)?,
            &PredefinedMenuItem::separator(app)?,
            &command_item(app, MenuCommand::ZoomReset)?,
            &command_item(app, MenuCommand::ZoomIn)?,
            &command_item(app, MenuCommand::ZoomOut)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;

    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, CLOSE_WINDOW_ID, "Close Window", true, None::<&str>)?,
        ],
    )?;

    let help_menu = Submenu::with_id_and_items(
        app,
        HELP_SUBMENU_ID,
        "Help",
        true,
        &[
            &command_item(app, MenuCommand::Shortcuts)?,
            &MenuItem::with_id(app, HELP_ID, "Quewd Help", true, None::<&str>)?,
        ],
    )?;

    Menu::with_items(
        app,
        &[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ],
    )
}

/// Handles the menu's own items; predefined items act natively.
fn on_menu_event(app: &AppHandle<AppRuntime>, event: MenuEvent) {
    let id = event.id().as_ref();
    if id == HELP_ID {
        if let Err(error) = app.opener().open_url(HELP_URL, None::<&str>) {
            tracing::warn!(%error, "could not open Quewd help");
        }
        return;
    }
    if id == RELOAD_ID {
        if let Some(window) = focused_window(app) {
            if let Err(error) = window.reload() {
                tracing::warn!(%error, window = %window.label(), "reload failed");
            }
        }
        return;
    }
    if let Some(command) = MenuCommand::from_id(id) {
        // Settings and the update check also work with no window focused
        // (e.g. every window minimized): fall back to the first window.
        let window = focused_window(app).or_else(|| app.webview_windows().into_values().next());
        let Some(window) = window else {
            return;
        };
        let target = EventTarget::webview_window(window.label());
        let payload = MenuCommandPayload { id: command.id() };
        if let Err(error) = app.emit_to(target, MENU_COMMAND_EVENT, payload) {
            tracing::warn!(%error, menu_item = id, window = %window.label(), "menu command failed");
        }
        return;
    }
    if id != CLOSE_TAB_ID && id != CLOSE_WINDOW_ID {
        return;
    }

    // Windows Tauri doesn't track (a sign-in popup wry opened, Web Inspector)
    // have no tabs and no listener: both items close them, as the default
    // Close Window item did.
    let Some(window) = focused_window(app) else {
        close_key_window();
        return;
    };

    let result = if id == CLOSE_TAB_ID {
        let target = EventTarget::webview_window(window.label());
        app.emit_to(target, CLOSE_TAB_EVENT, ())
    } else {
        window.close()
    };

    if let Err(error) = result {
        tracing::warn!(%error, menu_item = id, window = %window.label(), "menu item failed");
    }
}

fn focused_window(app: &AppHandle<AppRuntime>) -> Option<WebviewWindow<AppRuntime>> {
    app.webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false))
}

/// Closes the key window the way the default Close Window item does, by
/// sending it `performClose:`. Menu events arrive on the main thread.
fn close_key_window() {
    // SAFETY: called on the main thread; `sharedApplication` and `keyWindow`
    // take no arguments, `keyWindow` may be nil (checked), and `performClose:`
    // takes an optional sender.
    unsafe {
        let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        let window: *mut AnyObject = msg_send![app, keyWindow];
        if window.is_null() {
            return;
        }
        let _: () = msg_send![window, performClose: std::ptr::null::<AnyObject>()];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_command_has_its_fixed_id_and_round_trips() {
        let ids: Vec<&str> = MenuCommand::ALL.iter().map(|c| c.id()).collect();
        assert_eq!(
            ids,
            [
                "settings",
                "check-updates",
                "new-chat",
                "new-tab",
                "toggle-sidebar",
                "back",
                "forward",
                "zoom-reset",
                "zoom-in",
                "zoom-out",
                "shortcuts",
            ]
        );
        for command in MenuCommand::ALL {
            assert_eq!(MenuCommand::from_id(command.id()), Some(command));
        }
    }

    #[test]
    fn native_and_unknown_ids_are_not_page_commands() {
        for id in [
            RELOAD_ID,
            HELP_ID,
            CLOSE_TAB_ID,
            CLOSE_WINDOW_ID,
            "",
            "Settings",
        ] {
            assert_eq!(MenuCommand::from_id(id), None, "{id}");
        }
    }

    #[test]
    fn accelerators_match_mac_conventions() {
        let expected = [
            (MenuCommand::Settings, Some("CmdOrCtrl+,")),
            (MenuCommand::CheckUpdates, None),
            (MenuCommand::NewChat, Some("CmdOrCtrl+N")),
            (MenuCommand::NewTab, Some("CmdOrCtrl+T")),
            (MenuCommand::ToggleSidebar, Some("CmdOrCtrl+.")),
            (MenuCommand::Back, Some("CmdOrCtrl+[")),
            (MenuCommand::Forward, Some("CmdOrCtrl+]")),
            (MenuCommand::ZoomReset, Some("CmdOrCtrl+0")),
            (MenuCommand::ZoomIn, Some("CmdOrCtrl+=")),
            (MenuCommand::ZoomOut, Some("CmdOrCtrl+-")),
            (MenuCommand::Shortcuts, None),
        ];
        for (command, accelerator) in expected {
            assert_eq!(command.accelerator(), accelerator, "{command:?}");
        }
    }

    #[test]
    fn labels_carry_no_old_brand() {
        for command in MenuCommand::ALL {
            assert!(!command.label().contains("Macro"), "{command:?}");
        }
        assert_eq!(HELP_URL, "https://quewd.com");
    }

    #[test]
    fn payload_serializes_as_id_object() {
        let json = serde_json::to_string(&MenuCommandPayload { id: "new-chat" }).unwrap();
        assert_eq!(json, r#"{"id":"new-chat"}"#);
    }
}
