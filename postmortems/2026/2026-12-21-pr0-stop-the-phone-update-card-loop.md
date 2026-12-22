---
pr: 0
title: "fix(web): stop the phone update card loop and repair kept broken app files"
date: 2026-12-21
area: "web"
crates:
  - "web"
paths:
  - "apps/web/src/components/app/FatalError.tsx"
  - "apps/web/src/components/app/UpdateNotice.tsx"
  - "apps/web/src/components/app/sidebar-next/app-update.ts"
  - "apps/web/src/index.tsx"
  - "apps/web/src/lib/core/util/reloadForNewerBuild.test.ts"
  - "apps/web/src/lib/core/util/reloadForNewerBuild.ts"
  - "apps/web/src/lib/core/util/servedBuild.test.ts"
  - "apps/web/src/lib/core/util/servedBuild.ts"
  - "apps/web/src/lib/i18n/locales/en/nav.ts"
  - "apps/web/src/lib/service-clients/service-storage/graphql-soup.ts"
  - "apps/web/src/observability/reload.test.ts"
  - "apps/web/src/observability/reload.ts"
severity: user-facing
source: written
---

# fix(web): stop the phone update card loop and repair kept broken app files

Not yet opened as a pull request; the number is filled in when it is.

## Symptom

After a release, a phone showed "Something went wrong" on screens and a "new
version is ready" card that came back every time; pressing Reload did not help.

## Root cause

Three faults stacked. (1) After the one automatic reload per build, every later
failed screen load, and every cache takeover by a newer build kept alive
elsewhere, offered "new version" even when the server served the same build, so
Reload landed on the same failure and the card returned. (2) `reloadApp` latched
forever after its first call, so a reload the browser dropped (frozen or
back-forward-cached page) made every later Reload press do nothing. (3) The server
answers a missing `/app/*.js` with index.html (200, `max-age=14400` at the edge);
Chromium keeps that page under the script's name and a plain reload reuses it
for four hours. WebKit fetches a failed module again, so (3) does not affect iPhones.

## Fix

The page asks the server which build it serves (`/app/` entry scripts, no-store)
and offers a reload only when that differs, once per build per tab. Failed loads
first replace kept non-script copies (`cache: 'reload'`) and reload the same
build again only after a real repair (at most three per build). `reloadApp`
ignores only repeats within 3 s. The phone card is a one-line notice under the
header; the desktop rail popover no longer reopens on each failure. A proposed
server change keeps the previous build's hashed files and 404s missing ones.

## How it was found

User report with screenshots; reproduced in headless Chromium with the real HTTP
cache (local TLS front for `/app`, the rest passed to the live site).

## Prevention

Unit tests: no offer while the server serves the same build, notice once per
build, repair-reload cap, reload after a dropped reload, fingerprint ignores
runtime preload links. Proof scripts for the cache scenario live beside the
proof screenshots.

## Prior art

- `2026-11-01-pr8217-recover-from-native-and-lazy-chunk-build-skew.md`: added the
  bounded automatic reload this change builds on; it still offered a reload for
  the same build.
- `2026-12-03-pr13166-check-for-updates-while-running-and-apply-web.md`: the
  desktop rail update popover whose id now stays stable per build.
