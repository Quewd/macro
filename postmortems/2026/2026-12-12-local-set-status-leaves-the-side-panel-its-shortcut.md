---
pr: 0
title: "fix(web): Set status leaves the side panel its shortcut"
date: 2026-12-12
area: "web"
crates: []
paths:
  - "apps/web/src/features/next-soup/actions/use-entity-action-hotkeys.ts"
  - "apps/web/src/features/next-soup/actions/use-block-entity-commands.ts"
severity: user-facing
source: written
---

# fix(web): Set status leaves the side panel its shortcut

## Symptom

Shift+Cmd+S opened and closed the side panel on some pages and did nothing, or
opened the status menu, on lists and tasks.

## Root cause

Lists and open items registered "Set status" on the same keys in a nearer
scope, which eclipses the global command.

## Fix

"Set status" is Shift+S, next to the other single-letter item actions.

## How it was found

Code reading after a report.

## Prevention

`hotkeys.test.ts` covers a scoped command reaching the global one when it does
not apply. No test covers the key choice itself.

## Prior art

None found.
