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

#[test]
fn no_menu_shortcut_takes_a_page_hotkey() {
    for item in MENU_ACTIONS {
        let Some(accelerator) = item.accelerator else {
            continue;
        };
        for page_key in PAGE_OWNED_KEYS {
            assert_ne!(
                normalized(accelerator),
                normalized(page_key),
                "{} would take {page_key} from the page",
                item.label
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
