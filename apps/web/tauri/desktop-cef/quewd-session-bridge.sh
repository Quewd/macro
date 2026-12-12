#!/bin/bash
# quewd-session-bridge.sh: keep the session bridge running, so every Claude Code and Codex session on this Mac
# shows in Quewd (Agents > On this Mac), new ones within 5 seconds.
#
#   ./quewd-session-bridge.sh connect   one command: point it at the Quewd the app uses, then start it
#   ./quewd-session-bridge.sh start     start under launchd: at login, and again if it stops
#   ./quewd-session-bridge.sh stop
#   ./quewd-session-bridge.sh status    running or not, which Quewd it trusts, how many sessions it sees on disk
#   ./quewd-session-bridge.sh install   copy a fresh build into ~/.quewd-desktop/bin
#   ./quewd-session-bridge.sh use cloud|local   which Quewd checks the app's sign-in (default: cloud)
#
# The bridge listens on 127.0.0.1:47616 only and lets in only Quewd tokens of the users in
# ~/.config/quewd/session-bridge.json (allowedUsers). This script never adds a user: it changes authUrl only.
BUILT=${QUEWD_BRIDGE_BUILD:-$HOME/QUEWD/11_IN_PROGRESS/macro-quewd-v2/target/release/quewd-session-bridge}
HOMEDIR=$HOME/.quewd-desktop
APP=$HOMEDIR/bin/quewd-session-bridge
# Starts at login (Eric 2026-12-11: "setting it to start automatically" approved).
AGENTS_DIR=$HOME/Library/LaunchAgents
LABEL=com.quewd.session-bridge
CONF=$HOME/.config/quewd/session-bridge.json
LOG=$HOME/Library/Logs/quewd-session-bridge.log
DOMAIN=gui/$(id -u)
PORT=47616
CLOUD_AUTH=https://v2-api.quewd.com/auth
LOCAL_AUTH=http://localhost:8080

running() { launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -q "state = running"; }
listener() { lsof -nP -iTCP:$PORT -sTCP:LISTEN -t 2>/dev/null | head -1; }

use() {
  local url
  case "$1" in cloud) url=$CLOUD_AUTH ;; local) url=$LOCAL_AUTH ;; *) echo "use: cloud or local"; return 2 ;; esac
  [ -f "$CONF" ] || { echo "refusing: no $CONF (it names the trusted users)"; return 1; }
  /usr/bin/python3 - "$CONF" "$url" <<'PY' || return 1
import json, sys
path, url = sys.argv[1], sys.argv[2]
conf = json.load(open(path))
if not conf.get('allowedUsers') and not conf.get('allowedOrganizations'):
    sys.exit('refusing: no allowedUsers in ' + path)
conf['authUrl'] = url
open(path, 'w').write(json.dumps(conf, indent=2) + '\n')
print('trusts sign-ins checked by', url)
PY
  chmod 600 "$CONF"
  running && { launchctl kickstart -k "$DOMAIN/$LABEL" && echo "restarted with the new setting"; }
  return 0
}

plist() {
  mkdir -p "$AGENTS_DIR"
  cat > "$AGENTS_DIR/$LABEL.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$APP</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PLIST
}

start() {
  [ -x "$APP" ] || { echo "refusing: no program at $APP (run: $0 install)"; return 1; }
  [ -f "$CONF" ] || { echo "refusing: no $CONF"; return 1; }
  plist
  rm -f "$HOMEDIR/launchd/$LABEL.plist"
  if running; then echo "bridge: already running (job file rewritten)"; return 0; fi
  local old; old=$(listener)
  if [ -n "$old" ]; then
    # A bridge started by hand holds the port: hand it over to launchd.
    ps -o command= -p "$old" | grep -q quewd-session-bridge || { echo "refusing: port $PORT is held by another program"; return 1; }
    kill "$old" && sleep 1
  fi
  launchctl bootstrap "$DOMAIN" "$AGENTS_DIR/$LABEL.plist" && sleep 1 && echo "bridge: started (at login, and again if it stops)"
}

stop() {
  rm -f "$AGENTS_DIR/$LABEL.plist"
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || { echo "bridge: not running under launchd"; return 0; }
  launchctl bootout "$DOMAIN/$LABEL" && echo "bridge: stopped"
}

status() {
  if running; then echo "bridge: running (launchd)"
  elif [ -n "$(listener)" ]; then echo "bridge: running by hand (pid $(listener)); '$0 start' hands it to launchd"
  else echo "bridge: not running"; fi
  [ -f "$CONF" ] && /usr/bin/python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); print("checks sign-ins with:", c.get("authUrl")); print("trusted users:", len(c.get("allowedUsers", [])), "teams:", len(c.get("allowedOrganizations", [])))' "$CONF"
  local claude codex
  claude=$(find "$HOME/.claude/projects" -name '*.jsonl' -not -path '*/subagents/*' 2>/dev/null | wc -l | tr -d ' ')
  codex=$(find "$HOME/.codex/sessions" -name 'rollout-*.jsonl' 2>/dev/null | wc -l | tr -d ' ')
  echo "on disk: $claude Claude Code, $codex Codex transcripts"
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: http://localhost:3009' "http://127.0.0.1:$PORT/sessions")
  echo "gate without a token: $code (401 = up and closed)"
}

case "$1" in
  connect) use "${2:-cloud}" && start ;;
  start)   start ;;
  stop)    stop ;;
  status)  status ;;
  use)     use "$2" ;;
  install)
    running && { echo "stop it first"; exit 1; }
    [ -x "$BUILT" ] || { echo "no build at $BUILT"; exit 1; }
    mkdir -p "$HOMEDIR/bin" && cp "$BUILT" "$APP.new" && mv -f "$APP.new" "$APP" && echo "installed $APP" ;;
  *) echo "usage: $0 connect|start|stop|status|install|use cloud|local"; exit 2 ;;
esac
