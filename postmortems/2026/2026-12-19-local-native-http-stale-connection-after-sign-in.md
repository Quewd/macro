---
pr: 0
title: "fix(native): reset pooled HTTP connections at sign-in"
date: 2026-12-19
area: "native"
crates:
  - "apps/web"
paths:
  - "apps/web/tauri/src-tauri/src/lib.rs"
  - "apps/web/src/lib/core/util/platformFetch.ts"
  - "apps/web/src/lib/service-clients/service-storage/graphql-soup.ts"
severity: user-facing
source: written
---

# fix(native): reset pooled HTTP connections at sign-in

Local branch `claude/phone-apps`, 2026-12-19.

## Symptom

On iOS, the first requests after sign-in all failed together ("[Network] error
sending request for url", no status), about half a second after sign-in.

## Root cause

Probable: the native HTTP client pooled a connection to v2-api while the person
sat on the login screen, and it was dead by the time sign-in finished. The
plugin resets only after a connect error, so the whole first burst failed. Not
confirmed from the Rust side; the evidence is that dropping the pool at sign-in
removed every failure (0 "error sending request" lines in three fresh-install
runs, against about 8 per run before).

## Fix

A `reset_http_connections` command drops the pool. The page calls it when the
soup session becomes active and when a native request fails to send. Home's
auto-retry stays as a backup.

## How it was found

Simulator console logs (WebKit page messages) lined up with sign-in time.

## Prevention

`platformFetch.test.ts` covers the reset after a failed send.

## Prior art

None found.
