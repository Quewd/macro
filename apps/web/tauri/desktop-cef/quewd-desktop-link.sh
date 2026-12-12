#!/bin/bash
# quewd-desktop-link.sh: keep Quewd Desktop running so Eric's own Claude (Claude Code) and ChatGPT (Codex)
# answer in the local Quewd app at all times, on his own plans (no API key).
#
#   ./quewd-desktop-link.sh start    start both helpers under launchd: they restart if they stop (not at login)
#   ./quewd-desktop-link.sh stop     stop both (their machines show Offline)
#   ./quewd-desktop-link.sh status   running or not, paired or not
#   ./quewd-desktop-link.sh log [claude|chatgpt] [lines]
#   ./quewd-desktop-link.sh pair     print each unpaired helper's current Approve link (codes renew every ~15 min)
#   ./quewd-desktop-link.sh install  copy a fresh build from the worktree into ~/.quewd-desktop/bin
#   QUEWD_LINK=cloud ./quewd-desktop-link.sh start|stop|status|log
#                                    the same two helpers paired with the V2 cloud (v2-api.quewd.com) instead,
#                                    so sessions on this Mac answer from any device (Eric approved 2026-12-11)
#
# Each helper runs under `caffeinate -s`, so this Mac does not go to sleep while it is on power: the app's
# backend also runs on this Mac, so a sleeping Mac would stop the chat anyway.
# Helpers talk only to the local stack (localhost, set in ~/.quewd-desktop/profiles/*.toml), get a clean
# environment (no ANTHROPIC_* or OPENAI_* key) and never self-update.
BUILT=/Users/ericgrundhoefer/QUEWD/11_IN_PROGRESS/macro-desktop/target/macrod-build/debug/quewd-desktop
HOMEDIR=$HOME/.quewd-desktop
APP=$HOMEDIR/bin/quewd-desktop
# Job files live here, not in ~/Library/LaunchAgents, so nothing starts at login (Eric has not asked for that).
AGENTS_DIR=$HOMEDIR/launchd
# Both agents work in ~/QUEWD, so its CLAUDE.md / AGENTS.md and project files load (Eric 2026-12-09).
WORKSPACE=$HOME/QUEWD
DOMAIN=gui/$(id -u)
# name profile agent
LINKS="claude quewd-local claude-code
chatgpt quewd-local-codex codex"
CLOUD_API="https://v2-api.quewd.com"
if [ "${QUEWD_LINK:-local}" = cloud ]; then
  LINKS="cloud-claude quewd-cloud claude-code
cloud-chatgpt quewd-cloud-codex codex"
fi
TMP=$(getconf DARWIN_USER_TEMP_DIR)
PATHS="$HOME/.local/bin:$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
hide() { sed -E -e 's/"code":"[^"]*"/"code":"[hidden]"/g' -e 's/pair=[A-Za-z0-9-]+/pair=[hidden]/g' -e 's/"token":"[^"]*"/"token":"[hidden]"/g' \
  -e 's/[Bb]earer [A-Za-z0-9._-]+/Bearer [hidden]/g' -e 's/mhns_[A-Za-z0-9_-]+/mhns_[hidden]/g'; }
label() { echo "com.quewd.desktop.$1"; }
cloud_only() {
  local conf="$HOMEDIR/profiles/$1.toml"
  [ -f "$conf" ] || { echo "refusing: no profile $conf"; return 1; }
  grep -Eq "^api_url = \"$CLOUD_API/agent-harness\"" "$conf" || { echo "refusing: api_url in $1 is not $CLOUD_API"; return 1; }
  grep -Eq "^storage_url = \"$CLOUD_API/dss\"" "$conf" || { echo "refusing: storage_url in $1 is not $CLOUD_API"; return 1; }
  grep -q "^egress_url" "$conf" && { echo "refusing: $1 sets egress_url"; return 1; }
  return 0
}
one_stack() { if [ "${QUEWD_LINK:-local}" = cloud ]; then cloud_only "$1"; else local_only "$1"; fi; }
local_only() {
  local conf="$HOMEDIR/profiles/$1.toml"
  [ -f "$conf" ] || { echo "refusing: no profile $conf"; return 1; }
  for key in api_url storage_url web_url; do
    grep -Eq "^$key = \"http://localhost:[0-9]+(/[^@\"]*)?\"" "$conf" || { echo "refusing: $key in $1 is not the local stack"; return 1; }
  done
  grep -q "^egress_url" "$conf" && { echo "refusing: $1 sets egress_url"; return 1; }
  return 0
}
plist() { # name profile agent
  local dir="$HOMEDIR/$2"
  mkdir -p "$dir"
  cat > "$AGENTS_DIR/$(label "$1").plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$(label "$1")</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/caffeinate</string><string>-s</string>
    <string>/usr/bin/env</string><string>-i</string>
    <string>HOME=$HOME</string><string>USER=$USER</string><string>LOGNAME=$USER</string><string>SHELL=/bin/zsh</string>
    <string>LANG=en_US.UTF-8</string><string>TMPDIR=$TMP</string><string>PATH=$PATHS</string><string>QUEWD_DESKTOP_NO_UPDATE=1</string>
    <string>$APP</string><string>service</string><string>--ignore-stdin-eof</string>
    <string>--profile</string><string>$2</string><string>--agent</string><string>$3</string>
    <string>--workspace</string><string>$WORKSPACE</string>
  </array>
  <key>WorkingDirectory</key><string>$dir</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>20</integer>
  <key>StandardOutPath</key><string>$dir/service.out</string>
  <key>StandardErrorPath</key><string>$dir/service.out</string>
</dict></plist>
PLIST
}
running() { launchctl print "$DOMAIN/$(label "$1")" 2>/dev/null | grep -q "state = running"; }
each() { echo "$LINKS" | while read -r name profile agent; do "$@" "$name" "$profile" "$agent"; done; }
do_start() {
  [ -f "$HOMEDIR/profiles/$2.toml" ] || { echo "$1: no profile, skipped"; return; }
  one_stack "$2" || return
  [ -x "$APP" ] || { echo "refusing: no program at $APP (run: $0 install)"; return; }
  mkdir -p "$AGENTS_DIR"; plist "$@"
  launchctl print "$DOMAIN/$(label "$1")" >/dev/null 2>&1 && { echo "$1: already running (job file rewritten)"; return; }
  launchctl bootstrap "$DOMAIN" "$AGENTS_DIR/$(label "$1").plist" && echo "$1: started (restarts if it stops; not at login)"
}
do_stop() {
  rm -f "$AGENTS_DIR/$(label "$1").plist"
  launchctl print "$DOMAIN/$(label "$1")" >/dev/null 2>&1 || { echo "$1: not running"; return; }
  launchctl bootout "$DOMAIN/$(label "$1")" && echo "$1: stopped"
}
do_status() {
  running "$1" && echo "$1: running" || echo "$1: not running"
  [ -f "$HOMEDIR/profiles/$2.toml" ] && env -i HOME="$HOME" PATH="$PATHS" "$APP" inspect --profile "$2" 2>/dev/null | hide; echo
}
do_pair() {
  # The helper renews its code before it lapses; print the newest still unapproved.
  out="$HOMEDIR/$2/service.out"
  [ -f "$out" ] || { echo "$1: not started"; return; }
  if env -i HOME="$HOME" PATH="$PATHS" "$APP" inspect --profile "$2" 2>/dev/null | grep -q '"paired":true'; then
    echo "$1: paired"; return
  fi
  grep '"event":"pairing"' "$out" | tail -1 | sed -E 's/.*"url":"([^"]*)".*"expires_at":"([^".]*)[^"]*".*/'"$1"': \1  (until \2 UTC)/'
}
case "$1" in
  start)  each do_start ;;
  stop)   each do_stop ;;
  status) each do_status ;;
  pair)   each do_pair ;;
  log)
    profile=$(echo "$LINKS" | awk -v n="${2:-claude}" '$1==n{print $2}')
    [ -n "$profile" ] || { echo "log: claude or chatgpt"; exit 2; }
    tail -n "${3:-20}" "$HOMEDIR/$profile/service.out" | hide ;;
  install)
    running claude || running chatgpt && { echo "stop it first"; exit 1; }
    [ -x "$BUILT" ] || { echo "no build at $BUILT"; exit 1; }
    mkdir -p "$HOMEDIR/bin" && cp "$BUILT" "$APP.new" && mv -f "$APP.new" "$APP" && echo "installed $("$APP" --version)" ;;
  *) echo "usage: $0 start|stop|status|pair|log [claude|chatgpt] [lines]|install"; exit 2 ;;
esac
