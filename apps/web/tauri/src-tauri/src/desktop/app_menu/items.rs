//! The Quewd items of the macOS app menu, kept free of Tauri so their rules
//! are tested on their own (`rustc --test items.rs`).

/// A menu item the frontend carries out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct MenuAction {
    /// The menu item's id.
    pub id: &'static str,
    pub label: &'static str,
    /// The native shortcut, if the key is free in every page.
    pub accelerator: Option<&'static str>,
    /// The name the frontend receives.
    pub action: &'static str,
}

pub(crate) const NEW_CHAT: MenuAction = MenuAction {
    id: "quewd_new_chat",
    label: "New Chat",
    accelerator: Some("CmdOrCtrl+N"),
    action: "new-chat",
};
pub(crate) const SEARCH: MenuAction = MenuAction {
    id: "quewd_search",
    label: "Search…",
    accelerator: None,
    action: "search",
};
pub(crate) const SETTINGS: MenuAction = MenuAction {
    id: "quewd_settings",
    label: "Settings…",
    accelerator: Some("CmdOrCtrl+,"),
    action: "settings",
};
pub(crate) const TOGGLE_SIDEBAR: MenuAction = MenuAction {
    id: "quewd_toggle_sidebar",
    label: "Toggle Sidebar",
    accelerator: None,
    action: "toggle-sidebar",
};
pub(crate) const BACK: MenuAction = MenuAction {
    id: "quewd_back",
    label: "Back",
    accelerator: None,
    action: "back",
};
pub(crate) const FORWARD: MenuAction = MenuAction {
    id: "quewd_forward",
    label: "Forward",
    accelerator: None,
    action: "forward",
};
pub(crate) const KEYBOARD_SHORTCUTS: MenuAction = MenuAction {
    id: "quewd_keyboard_shortcuts",
    label: "Keyboard Shortcuts",
    accelerator: None,
    action: "keyboard-shortcuts",
};

/// A menu item the native side carries out on the window's webview, so it
/// works even when the page is stuck and its listeners are gone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct NativeItem {
    pub id: &'static str,
    pub label: &'static str,
    pub accelerator: Option<&'static str>,
}

/// Reloads the page. No page hotkey uses Cmd+R, so it is a native shortcut.
pub(crate) const RELOAD: NativeItem = NativeItem {
    id: "quewd_reload",
    label: "Reload",
    accelerator: Some("CmdOrCtrl+R"),
};
/// Reloads the page and refetches every file instead of using the cache.
pub(crate) const FORCE_RELOAD: NativeItem = NativeItem {
    id: "quewd_force_reload",
    label: "Force Reload",
    accelerator: Some("Shift+CmdOrCtrl+R"),
};

/// Every item the native side carries out; the tests hold it to the page keys.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) const NATIVE_ITEMS: [NativeItem; 2] = [RELOAD, FORCE_RELOAD];

/// Every item the frontend carries out.
pub(crate) const MENU_ACTIONS: [MenuAction; 7] = [
    NEW_CHAT,
    SEARCH,
    SETTINGS,
    TOGGLE_SIDEBAR,
    BACK,
    FORWARD,
    KEYBOARD_SHORTCUTS,
];

/// Keys a page hotkey uses, so no native item may take them: Cmd+K opens
/// search globally but lists bind it to their own commands, and Cmd+Shift+S
/// toggles the sidebar but sends an email in compose and sets status in lists.
/// Only the tests read it; it is the rule the items above are held to.
#[cfg_attr(not(test), allow(dead_code))]
/// Keys pages own. Cmd+[ and Cmd+] go back and forward as page hotkeys, so
/// editors that arrange layers or size brushes with them keep them.
pub(crate) const PAGE_OWNED_KEYS: [&str; 4] = [
    "CmdOrCtrl+K",
    "Shift+CmdOrCtrl+S",
    "CmdOrCtrl+[",
    "CmdOrCtrl+]",
];

/// The frontend action a menu item id stands for.
pub(crate) fn menu_action(id: &str) -> Option<&'static str> {
    MENU_ACTIONS
        .iter()
        .find(|item| item.id == id)
        .map(|item| item.action)
}

#[cfg(test)]
#[path = "items/test.rs"]
mod test;
