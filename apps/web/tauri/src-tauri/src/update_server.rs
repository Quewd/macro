//! Which bundle update server a build uses. Kept free of Tauri so the rule is
//! tested on its own (`rustc --edition 2024 --test update_server.rs`).

/// The update server named at build time, if any. Blank means none: a build
/// with no server of Quewd's own must not fall back to another one.
pub(crate) fn configured(build_value: Option<&'static str>) -> Option<&'static str> {
    build_value.map(str::trim).filter(|url| !url.is_empty())
}

#[cfg(test)]
#[path = "update_server/test.rs"]
mod test;
