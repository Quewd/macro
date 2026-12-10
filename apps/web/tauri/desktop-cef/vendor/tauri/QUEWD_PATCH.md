# Vendored `tauri` (macro-inc/tauri rev 92842818, crate 2.11.5)

Copied from `cargo vendor` of this workspace, with one change in
`src/webview/mod.rs` (`on_message`): the ACL exemption for
`plugin:__TAURI_CHANNEL__|fetch` applies to the app's own (local) pages only.
Upstream exempts every origin, so a web page in an in-app browser tab could
read the app-wide channel queue. Drop this copy once the fork carries the fix.
