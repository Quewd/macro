//! One rule for "is this the same name": trimmed, inner whitespace collapsed,
//! case folded. Folders, clients and projects all compare names this way, so a
//! second "Acme  Corp" next to "acme corp" is refused, not created.
//! Same rule as the quewd.com side (normalized name per owner and parent).

/// The comparison form of a name.
pub fn normalize_name(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::normalize_name;

    #[test]
    fn case_spacing_and_edges_do_not_make_a_new_name() {
        assert_eq!(normalize_name("  Acme   Corp "), "acme corp");
        assert_eq!(normalize_name("ACME corp"), normalize_name("acme\tCorp"));
    }

    #[test]
    fn different_names_stay_different() {
        assert_ne!(normalize_name("Acme"), normalize_name("Acme Inc"));
        assert_eq!(normalize_name("   "), "");
    }
}
