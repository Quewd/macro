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
alive() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }
case "$1" in
  start)
    alive && { echo "already running (pid $(cat "$PIDFILE"))"; exit 0; }
    grep -q 'storage_url = "http://localhost:' "$HOME/.macrod/profiles/$PROFILE.toml" || { echo "refusing: profile is not pointed at the local stack"; exit 1; }
    mkdir -p "$DIR/workspace"
    nohup env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" \
      PATH="$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" MACROD_NO_UPDATE=1 \
      "$MACROD" service --ignore-stdin-eof --profile "$PROFILE" --agent claude-code --workspace "$DIR/workspace" >>"$OUT" 2>&1 </dev/null &
    echo $! > "$PIDFILE"; sleep 2
    alive && echo "started (pid $(cat "$PIDFILE")), log $OUT" || { echo "failed to start:"; tail -5 "$OUT"; exit 1; } ;;
  stop)
    alive && { kill "$(cat "$PIDFILE")"; sleep 2; alive && echo "still running" || echo "stopped"; } || echo "not running"
    rm -f "$PIDFILE" ;;
  status)
    alive && echo "macrod running (pid $(cat "$PIDFILE"))" || echo "macrod not running"
    run inspect --profile "$PROFILE" | sed -E 's/"token":"[^"]*"/"token":"[hidden]"/' ; echo ;;
  log) tail -${2:-20} "$OUT" | sed -E -e 's/"code":"[^"]*"/"code":"[hidden]"/; s/pair=[A-Z0-9-]+/pair=[hidden]/' -e 's/mhns_[A-Za-z0-9_-]+/mhns_[hidden]/g' ;;
  *) echo "usage: $0 start|stop|status|log [lines]"; exit 2 ;;
esac
