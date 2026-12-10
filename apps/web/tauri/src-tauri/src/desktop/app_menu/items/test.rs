use super::*;

/// Accelerators compare without case or modifier order: "Shift+CmdOrCtrl+S"
/// and "cmdorctrl+shift+s" are the same key.
fn normalized(accelerator: &str) -> Vec<String> {
    let mut parts: Vec<String> = accelerator
        .split('+')
        .map(|part| part.trim().to_ascii_lowercase())
        .collect();
    parts.sort();
    parts
}

/// Every native shortcut in the menu, from page actions and native items.
fn menu_accelerators() -> Vec<(&'static str, &'static str)> {
    MENU_ACTIONS
        .iter()
        .filter_map(|item| Some((item.label, item.accelerator?)))
        .chain(
            NATIVE_ITEMS
                .iter()
                .filter_map(|item| Some((item.label, item.accelerator?))),
        )
        .collect()
}

#[test]
fn no_menu_shortcut_takes_a_page_hotkey() {
    for (label, accelerator) in menu_accelerators() {
        for page_key in PAGE_OWNED_KEYS {
            assert_ne!(
                normalized(accelerator),
                normalized(page_key),
                "{label} would take {page_key} from the page"
            );
        }
    }
}

#[test]
fn desktop_shortcuts_are_the_standard_ones() {
    assert_eq!(NEW_CHAT.accelerator, Some("CmdOrCtrl+N"));
    assert_eq!(SETTINGS.accelerator, Some("CmdOrCtrl+,"));
    // Back and Forward show no native key: Cmd+[ and Cmd+] are page hotkeys.
    assert_eq!(BACK.accelerator, None);
    assert_eq!(FORWARD.accelerator, None);
}

#[test]
fn every_item_has_a_unique_id_and_action() {
    for (index, item) in MENU_ACTIONS.iter().enumerate() {
        for other in &MENU_ACTIONS[index + 1..] {
            assert_ne!(item.id, other.id);
            assert_ne!(item.action, other.action);
        }
        assert_eq!(menu_action(item.id), Some(item.action));
    }
    assert_eq!(menu_action("close_tab"), None);
    assert_eq!(menu_action("unknown"), None);
}

#[test]
fn labels_use_quewd_names() {
    for item in MENU_ACTIONS {
        assert!(
            !item.label.to_ascii_lowercase().contains("macro"),
            "{}",
            item.label
        );
    }
}

#[test]
fn reload_is_cmd_r_and_force_reload_shift_cmd_r() {
    assert_eq!(RELOAD.accelerator, Some("CmdOrCtrl+R"));
    assert_eq!(FORCE_RELOAD.accelerator, Some("Shift+CmdOrCtrl+R"));
}

#[test]
fn no_two_items_share_a_shortcut_or_id() {
    let accelerators = menu_accelerators();
    for (index, (label, key)) in accelerators.iter().enumerate() {
        for (other, other_key) in &accelerators[index + 1..] {
            assert_ne!(
                normalized(key),
                normalized(other_key),
                "{label} and {other}"
            );
        }
    }
    for item in NATIVE_ITEMS {
        assert_eq!(
            menu_action(item.id),
            None,
            "{} is not a page action",
            item.label
        );
        assert!(MENU_ACTIONS.iter().all(|action| action.id != item.id));
    }
}
