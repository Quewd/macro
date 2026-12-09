#!/usr/bin/env bash
# Start/stop the local backend stack. Local helper, not upstream.
# The stack only runs on Linux, so it lives in the colima VM: a clone of this branch at
# /mnt/lima-colima/macro-stack/macro, built inside the repo's Nix shell. Data survives stop/up.
# Usage: ./local-backend.sh up | stop | status | rebuild [--services a,b] | logs [--service name] | sync
set -euo pipefail
cmd="${1:-status}"; shift || true
colima status >/dev/null 2>&1 || colima start
vm() { colima ssh -- bash -c "$1"; }
# After a Mac restart the VM mounts /nix late and the Nix daemon stays down; start it (no-op when up).
vm "sudo systemctl start nix-daemon.socket nix-daemon.service" >/dev/null 2>&1 || true
run="cd /mnt/lima-colima/macro-stack && ./in-shell.sh just run_local"
shim=/mnt/lima-colima/macro-stack/hostshim
# The link that lets this Mac's own Claude Code answer in the app starts and stops with the stack.
link="$(cd "$(dirname "$0")" && pwd)/claude-link.sh"
case "$cmd" in
  # The stack names its public address after `hostname` (the VM's is "colima", which the Mac cannot
  # resolve). A shim first on PATH answers "localhost", so sign-in and MCP addresses work from the Mac.
  up)      mkdir -p "$HOME/.quewd-desktop/quewd-local"
           # Waits (up to 10 min) for the agent service to answer, then starts the link.
           ( for _ in $(seq 120); do nc -z localhost 8101 2>/dev/null && { "$link" start; break; }; sleep 5; done ) >>"$HOME/.quewd-desktop/quewd-local/link-start.log" 2>&1 &
           vm "mkdir -p $shim && printf '#!/bin/sh\\necho localhost\\n' > $shim/hostname && chmod +x $shim/hostname"
           vm "cd /mnt/lima-colima/macro-stack && ./in-shell.sh bash -c 'PATH=$shim:\$PATH just run_local --no-doppler'" ;;
  stop)    "$link" stop || true
           vm "$run stop" ;;
  status)  "$link" status || true
           vm "$run status" ;;
  rebuild) vm "$run rebuild $*" ;;
  logs)    vm "$run logs $*" ;;
  # Pull this worktree's committed branch into the VM clone (then: rebuild).
  sync)    vm "cd /mnt/lima-colima/macro-stack/macro && git -c safe.directory='*' pull --ff-only" ;;
  *) echo "usage: $0 up|stop|status|rebuild|logs|sync" >&2; exit 2 ;;
esac
