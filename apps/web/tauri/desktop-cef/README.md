# desktop-cef

macOS Chromium (CEF) build notes and debugging recipes. See `AGENTS.md` for
architecture scope and invariants, and `../src-tauri/README.md` for native
updates, cookies, and crash reports.

## Driving a local build over CDP

To reproduce a frontend bug in Chromium as the macOS app runs it, launch a dev
build against a Vite server and connect Playwright via `connectOverCDP`:

1. Patch `src/main.rs` locally (**never commit**) so the runtime listens for CDP
   and isolates its cache from the installed app:
   - `.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port { port: 9334, allowed_origins: vec![] })`
   - `.root_cache_path("<scratch dir>")` on the `Cef` builder.
2. `echo development > ../src-tauri/.macro-tauri-env` (gitignored; otherwise
   `build.rs` expects a built `dist/`).
3. From `apps/web/tauri/desktop-cef`, fetch Cargo's git dependencies so the
   `macro-cef` Tauri checkout exists: `cargo fetch`.
4. Build the `macro-cef` Tauri CLI once from cargo's checkout
   (`~/.cargo/git/checkouts/tauri-*/9284281`):
   `RUSTUP_TOOLCHAIN=1.95.0 cargo build --release -p tauri-cli`. Put `ninja` on
   `PATH` (`nix shell nixpkgs#ninja`) and point `CEF_PATH` at a disk with room.
5. Run from `apps/web/tauri/desktop-cef`:
   ```sh
   RUSTUP_TOOLCHAIN=1.95.0 <cli>/cargo-tauri dev --no-watch \
     -c '{"identifier":"com.quewd.desktop.<name>","productName":"Quewd <name>","build":{"beforeDevCommand":"","devUrl":"http://localhost:3009/<page>"}}'
   ```
   A distinct `identifier` avoids colliding with the installed app's Application
   Support data and single-instance lock. Only `localhost:3000`–`3009`
   (`ALLOWED_DOMAINS` in `../src-tauri/src/lib.rs`) render inside the webview;
   backend-free `browser-test/*.html` fixtures work with no sign-in.
6. Attach via `chromium.connectOverCDP('http://127.0.0.1:9334')`. CDP enters
   Chromium's renderer input pipeline directly and skips AppKit event timing.

## Building the app that shows the live site

`tauri.release.conf.json` makes the app open `https://quewd.com/app/` as its own
page instead of packing a copy of the site, so website releases reach the app
without a new build. From the repo root, with the release's tag:

```sh
node apps/web/scripts/desktop-release.mjs prepare refs/tags/v2026.12.16.0
node apps/web/scripts/desktop-release.mjs tauri-config /tmp/stamp.json
cd apps/web/tauri/desktop-cef
RUSTUP_TOOLCHAIN=1.95.0 <cli>/cargo-tauri build --target aarch64-apple-darwin \
  --bundles app -c /tmp/stamp.json -c tauri.release.conf.json
git checkout ../desktop-release.json   # `prepare` rewrote it for this build
```

`prepare` turns updates on and numbers the build; a release build without them
fails (`../src-tauri/build_checks/hosted_release.rs`). Native requests to the
whole site (`../src-tauri/hosted-app-capability.json`) exist only in this build.

`binaries/quewd-desktop-<target>` (the agent daemon, `cargo build --release -p coding_agent_worker`) must exist here and in `../src-tauri`, and
`../src-tauri/.macro-tauri-env` must be absent or say `production`. `build.rs` refuses any other address: the origin
named there gets the app's native commands. The navigation rules are
`QuewdNavigationPlugin::with_hosted_app`; adding the site to `ALLOWED_DOMAINS`
instead opens an empty window. The Nix release still packs its own copy.

## Bumping CEF with proprietary codecs

Releases embed CEF built with H.264/HEVC/AAC codecs, pinned per architecture in
`cef-codecs.json` (`assets.aarch64`, `assets.x86_64`) and consumed by
`nix/tauri-desktop.nix`. `checks/checks/python/cef_codecs_version.py` (`just
checks`) enforces that `cefVersion` matches the `cef` crate in `Cargo.lock`.

1. On a PR bumping `cef`, update `cefVersion`, `cefCommit` (`g<hash>`),
   Chromium branch, `releaseTag`, and per-arch `asset` in `cef-codecs.json` with
   empty `sha256` strings (empty `sha256` falls back to codec-less CDN CEF with
   a warning).
2. Run the `Build CEF with codecs` workflow (`build_cef_codecs.yml`) — one
   multi-hour job per architecture (x86_64 cross-compiles on the large macOS
   runner).
3. Copy each published `sha256` from the run summary into `cef-codecs.json`.
   Release tags build Intel only once `assets.x86_64.sha256` is pinned
   (`decide_intel_desktop.sh`).
