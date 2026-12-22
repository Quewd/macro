//! What a release build of the hosted app must carry. Used by `build.rs` and
//! tested from `src/test.rs`.

/// An installed app without updates stays on its first version forever, so a
/// release must come from the release step (`desktop-release.mjs prepare <tag>`,
/// then `tauri-config`), which turns updates on and numbers the build.
pub fn check(config: &serde_json::Value, profile: &str) -> Result<(), String> {
    if profile != "release" {
        return Ok(());
    }
    let plugins = &config["plugins"];
    let missing = if plugins["desktop-update"]["enabled"] != true {
        "updates are off"
    } else if plugins["quewd-bundle-updater"]["nativeBuild"]
        .as_u64()
        .is_none_or(|build| build == 0)
    {
        "the build has no number"
    } else if plugins["updater"]["pubkey"]
        .as_str()
        .is_none_or(str::is_empty)
        || plugins["updater"]["endpoints"][0]
            .as_str()
            .is_none_or(|endpoint| !endpoint.starts_with("https://"))
    {
        "the updater has no key or address"
    } else {
        return Ok(());
    };
    Err(format!(
        "{missing}: run `node apps/web/scripts/desktop-release.mjs prepare <tag>` and \
         `tauri-config <file>`, then pass that file with `-c` (desktop-cef/README.md)"
    ))
}
