---
pr: 0
title: "The website asked each visitor's computer for a local bridge"
date: 2026-12-16
area: "agents"
crates: []
paths:
  - "apps/web/src/features/terminal-sessions"
severity: user-facing
source: written
---

# The website asked each visitor's computer for a local bridge

## Symptom

Chat pages on the website requested `127.0.0.1:47616` every few seconds and
logged a failed request each time.

## Root cause

The client of the session bridge, a process that runs beside the desktop app,
sent its requests from every page and relied on them failing.

## Fix

`bridgeClientFor` gives the client no token, so it sends nothing, unless the
page is the desktop app or is served from this computer. The lists then come
from the cloud copy, as they did after a failed request.

## How it was found

Reading the console on the website's chat page.

## Prevention

`features/terminal-sessions/core/live.test.ts`.

## Prior art

None found for the session bridge in `postmortems/`.
