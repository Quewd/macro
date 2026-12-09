#!/bin/bash
# claude-link.sh: start/stop the link that lets the local Quewd app run Claude Code on this Mac.
#
#   ./claude-link.sh start    start macrod (profile quewd-local) in the background
#   ./claude-link.sh stop     stop it (the machine shows Offline in Settings > Machines)
#   ./claude-link.sh status   running or not, paired or not
#   ./claude-link.sh log      last lines of its log
#
# macrod is built from the worktree (target/macrod-build). It talks only to the local stack
# (http://localhost:8086 and :8101, set in ~/.macrod/profiles/quewd-local.toml) and runs Claude Code under
# Eric's existing Claude Code login, in ~/.macrod/quewd-local/workspace. It gets a clean environment:
# no ANTHROPIC_* key, so usage goes to the Claude plan. Self-update is off.
WORKTREE=/Users/ericgrundhoefer/QUEWD/11_IN_PROGRESS/macro-desktop
MACROD=$WORKTREE/target/macrod-build/debug/macrod
DIR=$HOME/.macrod/quewd-local
PIDFILE=$DIR/macrod.pid
OUT=$DIR/service.out
PROFILE=quewd-local
run() { env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" \
  PATH="$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" MACROD_NO_UPDATE=1 "$MACROD" "$@"; }
# Running only if the recorded pid is still this program (a reused pid is not ours to stop).
alive() { [ -f "$PIDFILE" ] && ps -p "$(cat "$PIDFILE")" -o command= 2>/dev/null | grep -q "macrod service"; }
hide() { sed -E -e 's/"code":"[^"]*"/"code":"[hidden]"/g' -e 's/pair=[A-Za-z0-9-]+/pair=[hidden]/g' -e 's/"token":"[^"]*"/"token":"[hidden]"/g' \
  -e 's/[Bb]earer [A-Za-z0-9._-]+/Bearer [hidden]/g' -e 's/mhns_[A-Za-z0-9_-]+/mhns_[hidden]/g'; }
case "$1" in
  start)
    alive && { echo "already running (pid $(cat "$PIDFILE"))"; exit 0; }
    [ -x "$MACROD" ] || { echo "refusing: no built program at $MACROD (build it from the worktree first)"; exit 1; }
    for key in api_url storage_url web_url; do
      grep -q "^$key = \"http://localhost:" "$HOME/.macrod/profiles/$PROFILE.toml" || { echo "refusing: $key in the profile is not the local stack"; exit 1; }
    done
    mkdir -p "$DIR/workspace"
    nohup env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" \
      PATH="$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" MACROD_NO_UPDATE=1 \
      "$MACROD" service --ignore-stdin-eof --profile "$PROFILE" --agent claude-code --workspace "$DIR/workspace" >>"$OUT" 2>&1 </dev/null &
    echo $! > "$PIDFILE"; sleep 2
    alive && echo "started (pid $(cat "$PIDFILE")), log $OUT" || { echo "failed to start:"; tail -5 "$OUT" | hide; rm -f "$PIDFILE"; exit 1; } ;;
  stop)
    alive || { echo "not running"; rm -f "$PIDFILE"; exit 0; }
    kill "$(cat "$PIDFILE")"; sleep 2
    alive && { echo "still running (pid $(cat "$PIDFILE"))"; exit 1; }
    rm -f "$PIDFILE"; echo "stopped" ;;
  status)
    alive && echo "macrod running (pid $(cat "$PIDFILE"))" || echo "macrod not running"
    run inspect --profile "$PROFILE" | hide; echo ;;
  log) tail -n "${2:-20}" "$OUT" | hide ;;
  *) echo "usage: $0 start|stop|status|log [lines]"; exit 2 ;;
esac
