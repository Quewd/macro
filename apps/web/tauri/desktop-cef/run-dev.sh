#!/usr/bin/env bash
# Build and launch the macOS desktop app (Tauri + CEF) in dev mode against a local Vite server.
# Local helper, not upstream. Usage: ./run-dev.sh   (Ctrl-C stops the app; the Vite server keeps running)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WEB="$HERE/../.."
PORT="${PORT:-3009}"                       # must be 3000-3009 (ALLOWED_DOMAINS in ../src-tauri/src/lib.rs)
export RUSTUP_TOOLCHAIN=1.95.0
export CEF_PATH="${CEF_PATH:-$HOME/.cache/macro-cef}"
export PATH="/opt/homebrew/bin:$HOME/.cargo/bin:$HOME/.bun/bin:$PATH"
CLI_SRC="$(ls -d "$HOME"/.cargo/git/checkouts/tauri-*/9284281 2>/dev/null | head -1 || true)"
LOGS="$HERE/target/dev-logs"; mkdir -p "$LOGS" "$CEF_PATH"

printf development > "$HERE/../src-tauri/.macro-tauri-env"
if [ -z "$CLI_SRC" ]; then (cd "$HERE" && cargo fetch); CLI_SRC="$(ls -d "$HOME"/.cargo/git/checkouts/tauri-*/9284281 | head -1)"; fi
CLI="$CLI_SRC/target/release/cargo-tauri"
[ -x "$CLI" ] || (cd "$CLI_SRC" && cargo build --release -p tauri-cli)

if ! curl -s -o /dev/null "http://localhost:$PORT/app"; then
  [ -d "$WEB/node_modules" ] || (cd "$WEB/../.." && bun install --frozen-lockfile)
  (cd "$WEB" && bun run dev:prepare)      # builds any missing/stale WASM packages
  (cd "$WEB" && PORT="$PORT" MACRO_DEV_HTTPS=false nohup bun run --bun dev:server > "$LOGS/vite.log" 2>&1 &)
  until curl -s -o /dev/null "http://localhost:$PORT/app"; do sleep 2; done
fi

cd "$HERE"
exec "$CLI" dev --no-watch -c "{\"identifier\":\"com.macro.app.quewddev\",\"productName\":\"Macro Quewd Dev\",\"build\":{\"beforeDevCommand\":\"\",\"devUrl\":\"http://localhost:$PORT/app\"}}"
