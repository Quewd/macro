//! The macOS app menu: Quewd, File, Edit, View, Window and Help, as in other
//! desktop chat apps, with Quewd's names.
//!
//! Native menu shortcuts claim their key before the page's hotkeys see it, so
//! an item only gets a native shortcut when no page uses that key for
//! something else. Cmd+K (search, but also lists' own commands) and
//! Cmd+Shift+S (the sidebar, but also Send and Set status) stay page hotkeys,
//! and their items work by click; [`PAGE_OWNED_KEYS`] lists the keys this menu
//! must never take, and the tests hold it to that.
//!
//! Cmd+W: Tauri's default menu binds it to a native Close Window item, which
//! quit the app instead of closing a desktop tab. File > Close Tab takes Cmd+W
//! and forwards it to the focused window's frontend (`useCloseTabShortcut` in
//! `apps/web/src/components/app/tab-layout/close-tab-shortcut.ts`), which closes
//! the active tab, or the window when no other tab is open. Window > Close
//! Window keeps a way to close the window from the menu, without a shortcut.
//! The title bar's close button does not go through the menu.
//!
//! The other Quewd items send [`MENU_ACTION_EVENT`] with the action's name to
//! the focused window; `useDesktopMenuActions` in
//! `apps/web/src/components/app/desktop-menu-actions.ts` runs it.

use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use tauri::menu::{
    AboutMetadata, HELP_SUBMENU_ID, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, EventTarget, Manager, WebviewWindow};

use crate::AppRuntime;

mod items;

pub(crate) use items::{
    BACK, FORCE_RELOAD, FORWARD, KEYBOARD_SHORTCUTS, MenuAction, NEW_CHAT, NativeItem, RELOAD,
    SEARCH, SETTINGS, TOGGLE_SIDEBAR, menu_action,
};

/// The runtime build's way to reload past the HTTP cache, managed as state.
pub(crate) struct ForceReloadHook(pub(crate) crate::ForceReload);

/// The event the frontend listens for; keep in sync with `CLOSE_TAB_EVENT` in
/// `close-tab-shortcut.ts`.
const CLOSE_TAB_EVENT: &str = "desktop-close-tab";
const CLOSE_TAB_ID: &str = "close_tab";
const CLOSE_WINDOW_ID: &str = "close_window";

/// Carries a [`MenuAction`]'s name; keep in sync with `MENU_ACTION_EVENT` in
/// `desktop-menu-actions.ts`.
const MENU_ACTION_EVENT: &str = "desktop-menu-action";

/// Replaces Tauri's default menu with this one and handles its items. Installed
/// at setup from the desktop tree, so the shared `lib.rs` that mobile builds
/// compile stays untouched.
pub(crate) fn install(app: &AppHandle<AppRuntime>) -> tauri::Result<()> {
    app.set_menu(build(app)?)?;
    app.on_menu_event(on_menu_event);
    Ok(())
}

fn native_item(
    app: &AppHandle<AppRuntime>,
    item: NativeItem,
) -> tauri::Result<MenuItem<AppRuntime>> {
    MenuItem::with_id(app, item.id, item.label, true, item.accelerator)
}

fn item(app: &AppHandle<AppRuntime>, action: MenuAction) -> tauri::Result<MenuItem<AppRuntime>> {
    MenuItem::with_id(app, action.id, action.label, true, action.accelerator)
}

/// Builds the app menu, in the order macOS apps use.
fn build(app: &AppHandle<AppRuntime>) -> tauri::Result<Menu<AppRuntime>> {
    let package = app.package_info();
    let config = app.config();
    let name = package.name.clone();
    let about = AboutMetadata {
        name: Some(name.clone()),
        version: Some(package.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config
            .bundle
            .publisher
            .clone()
            .map(|publisher| vec![publisher]),
        ..Default::default()
    };

    let app_menu = Submenu::with_items(
        app,
        name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, Some(&format!("About {name}")), Some(about))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, SETTINGS)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(&format!("Hide {name}")))?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some(&format!("Quit {name}")))?,
        ],
    )?;

    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item(app, NEW_CHAT)?,
            &item(app, SEARCH)?,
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
            &native_item(app, RELOAD)?,
            &native_item(app, FORCE_RELOAD)?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, TOGGLE_SIDEBAR)?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, BACK)?,
            &item(app, FORWARD)?,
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
            &PredefinedMenuItem::maximize(app, Some("Zoom"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, CLOSE_WINDOW_ID, "Close Window", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::bring_all_to_front(app, None)?,
        ],
    )?;

    let help_menu = Submenu::with_id_and_items(
        app,
        HELP_SUBMENU_ID,
        "Help",
        true,
        &[&item(app, KEYBOARD_SHORTCUTS)?],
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
    if id == RELOAD.id || id == FORCE_RELOAD.id {
        reload(app, id == FORCE_RELOAD.id);
        return;
    }
    let action = menu_action(id);
    if action.is_none() && id != CLOSE_TAB_ID && id != CLOSE_WINDOW_ID {
        return;
    }

    // Windows Tauri doesn't track (a sign-in popup wry opened, Web Inspector)
    // have no tabs and no listener: Close Tab and Close Window close them, as
    // the default Close Window item did. Quewd's actions need the app's
    // window, so they bring it back first.
    let Some(window) = focused_window(app) else {
        match action {
            Some(action) => emit_to_main_window(app, action),
            None => close_key_window(),
        }
        return;
    };

    let target = EventTarget::webview_window(window.label());
    let result = match action {
        Some(action) => app.emit_to(target, MENU_ACTION_EVENT, action),
        None if id == CLOSE_TAB_ID => app.emit_to(target, CLOSE_TAB_EVENT, ()),
        None => window.close(),
    };

    if let Err(error) = result {
        tracing::warn!(%error, menu_item = id, window = %window.label(), "menu item failed");
    }
}

/// Reveals the startup window and sends it the action, for a menu click made
/// while no Quewd window has focus (all hidden, or a popup in front).
fn emit_to_main_window(app: &AppHandle<AppRuntime>, action: &'static str) {
    super::main_window::reveal(app);
    let Some(window) = main_window(app) else {
        tracing::warn!(action, "no Quewd window for menu action");
        return;
    };
    let target = EventTarget::webview_window(window.label());
    if let Err(error) = app.emit_to(target, MENU_ACTION_EVENT, action) {
        tracing::warn!(%error, action, "menu action failed");
    }
}

/// Reloads the focused Quewd window, or the startup window when none has
/// focus. Native, so it works when the page is stuck.
fn reload(app: &AppHandle<AppRuntime>, bypass_cache: bool) {
    let Some(window) = focused_window(app).or_else(|| main_window(app)) else {
        tracing::warn!("no Quewd window to reload");
        return;
    };
    let hook = app.try_state::<ForceReloadHook>().map(|hook| hook.0);
    let result = match (bypass_cache, hook) {
        (true, Some(force_reload)) => force_reload(&window),
        _ => window.reload().map_err(|error| error.to_string()),
    };
    if let Err(error) = result {
        tracing::warn!(%error, bypass_cache, window = %window.label(), "reload failed");
    }
}

/// The startup window by label; any other window only when it is gone.
fn main_window(app: &AppHandle<AppRuntime>) -> Option<WebviewWindow<AppRuntime>> {
    let mut windows = app.webview_windows();
    super::main_window::main_label(app)
        .and_then(|label| windows.remove(&label))
        .or_else(|| windows.into_values().next())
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
