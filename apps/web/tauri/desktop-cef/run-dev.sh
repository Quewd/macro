#!/usr/bin/env bash
# Build and launch the macOS desktop app (Tauri + CEF) in dev mode against a local Vite server.
# Local helper, not upstream. Usage: ./run-dev.sh   (returns once the app is launched; ./run-dev.sh stop quits it)
# The app and the Vite server run in their own sessions, detached from the shell that started them, so a
# signal to that shell or its process group (a tool session ending, a stack restart) cannot take down the
# app's GPU, network and renderer helpers. App output goes to target/dev-logs/app.log.
# BACKEND=local (default): the local stack behind https://localhost:8090 (start it with ./local-backend.sh up).
# BACKEND=hosted: Quewd's hosted dev services (closed to outside accounts).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WEB="$HERE/../.."
PORT="${PORT:-3009}"                       # must be 3000-3009 (ALLOWED_DOMAINS in ../src-tauri/src/lib.rs)
APP_ID="${APP_ID:-com.macro.app.quewddev}"  # a second copy needs its own id and name, or it hands off to this one
APP_NAME="${APP_NAME:-Quewd}"
export RUSTUP_TOOLCHAIN=1.95.0
# Dev builds use far more stack per call; give worker threads 64 MB so deep SQL parsing cannot overflow.
export RUST_MIN_STACK="${RUST_MIN_STACK:-67108864}"
export CEF_PATH="${CEF_PATH:-$HOME/.cache/macro-cef}"
export PATH="/opt/homebrew/bin:$HOME/.cargo/bin:$HOME/.bun/bin:$PATH"
CLI_SRC="$(ls -d "$HOME"/.cargo/git/checkouts/tauri-*/9284281 2>/dev/null | head -1 || true)"
LOGS="$HERE/target/dev-logs"; mkdir -p "$LOGS" "$CEF_PATH"
PIDFILE="$LOGS/app-$APP_ID.pid"

# Runs "$@" in a new session (its own process group, no controlling terminal), stdin from /dev/null.
# macOS has no setsid(1); perl forks first so setsid cannot fail on a group leader.
detach() { perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid() or die "setsid: $!"; exec @ARGV or die "exec: $!"' "$@" < /dev/null; }

if [ "${1:-}" = stop ]; then
  if [ -f "$PIDFILE" ] && kill -TERM -- "-$(cat "$PIDFILE")" 2>/dev/null; then echo "stopped $APP_NAME"; else echo "$APP_NAME is not running"; fi
  rm -f "$PIDFILE"
  exit 0
fi

printf development > "$HERE/../src-tauri/.macro-tauri-env"
if [ -z "$CLI_SRC" ]; then (cd "$HERE" && cargo fetch); CLI_SRC="$(ls -d "$HOME"/.cargo/git/checkouts/tauri-*/9284281 | head -1)"; fi
CLI="$CLI_SRC/target/release/cargo-tauri"
[ -x "$CLI" ] || (cd "$CLI_SRC" && cargo build --release -p tauri-cli)

if ! curl -s -o /dev/null "http://localhost:$PORT/app"; then
  [ -d "$WEB/node_modules" ] || (cd "$WEB/../.." && bun install --frozen-lockfile)
  (cd "$WEB" && bun run dev:prepare)      # builds any missing/stale WASM packages
  if [ "${BACKEND:-local}" = local ]; then
    curl -sk -o /dev/null -m 5 https://localhost:8090/app/ || { echo "local backend is not up: run ./local-backend.sh up" >&2; exit 1; }
    export VITE_LOCAL_BACKEND_ORIGIN=same-origin VITE_LOCAL_SERVERS=ALL VITE_LOCAL_STACK=true \
      VITE_AI_EDITING_WORKER_URL=/ai-editing VITE_ENABLE_BROWSER_OTEL=false \
      QUEWD_LOCAL_BACKEND_PROXY=https://localhost:8090 \
      QUEWD_LOCAL_BACKEND_ROUTES=/auth,/connection-gateway,/contacts,/dss,/email,/calendar,/notification,/unfurl,/image-proxy,/agent-harness,/preview,/scheduled-action,/cognition,/mcp,/websocket,/sync,/i,/lexical,/ai-editing,/static-file,/local-storage \
      NODE_EXTRA_CA_CERTS="$WEB/../../infra/local/certs/ca.pem"
  fi
  # Node, not Bun: Bun hangs on Vite's proxied WebSocket upgrades (docs/development/running-locally.md).
  (cd "$WEB" && PORT="$PORT" QUEWD_DEV_HTTPS=false detach node ../../node_modules/vite/bin/vite.js -c vite.config.ts > "$LOGS/vite.log" 2>&1)
  until curl -s -o /dev/null "http://localhost:$PORT/app"; do sleep 2; done
fi

cd "$HERE"
CONFIG="{\"identifier\":\"$APP_ID\",\"productName\":\"$APP_NAME\",\"build\":{\"beforeDevCommand\":\"\",\"devUrl\":\"http://localhost:$PORT/app\"}${EXTRA_CONFIG:-}}"
# The session leader writes its own pid (= its process group), then becomes the CLI.
detach bash -c 'echo $$ > "$1"; shift; exec "$@"' _ "$PIDFILE" "$CLI" dev --no-watch -c "$CONFIG" > "$LOGS/app.log" 2>&1
echo "$APP_NAME is building and launching in the background. Log: $LOGS/app.log  Stop: $0 stop"
