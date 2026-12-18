---
pr: 0
title: "fix(web): early identity answer is spent once and fenced to the account; beacon names services only"
date: 2026-12-17
area: "web"
crates:
  - "web"
paths:
  - "apps/web/src/index.tsx"
  - "apps/web/src/lib/core/util/early-identity.ts"
  - "apps/web/src/lib/core/util/early-identity.test.ts"
  - "apps/web/src/lib/queries/auth/user-info.ts"
  - "apps/web/src/observability/speed-beacon.test.ts"
severity: user-facing
source: written
---

# fix(web): early identity answer is spent once and fenced to the account; beacon names services only

Local commit 519390e01 on claude/speed-startup; no pull request number.

## Symptom

Found in review before release: the identity call started from the HTML could be reused by a later request after the account changed, and the timing beacon named more than the API service and sent a referrer.

## Root cause

The early answer was not tied to the first account session, the login flag, its age or the absence of a token on the consuming request, and it could be taken more than once.

## Fix

The answer is a page-level fetch the app's own request takes once, only while the session is still the first one, the login flag is unchanged, the answer is fresh and the request carries no token. The beacon names the API service only and sends no referrer. Not started in the native shell.

## How it was found

Review pass on the speed-startup work.

## Prevention

Unit tests in early-identity.test.ts cover each fence (second use, account change, stale answer, token present); speed-beacon.test.ts covers the allow-list.

## Prior art

None found.
