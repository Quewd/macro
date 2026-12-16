---
pr: 0
title: "fix(auth): a rejected session goes to sign-in and returns to the page"
date: 2026-12-16
area: "authentication"
crates: []
paths:
  - "apps/web/src/lib/core/auth/session-refresh.ts"
  - "apps/web/src/components/app/SessionExpiredRedirect.tsx"
  - "apps/web/src/lib/core/util/sign-in-path.ts"
severity: user-facing
source: written
---

# fix(auth): a rejected session goes to sign-in and returns to the page

## Symptom

When a session ended while the app was open, the page stayed up with every
request failing until it was reloaded by hand.

## Root cause

Only the first load looked at whether the session was alive. A refresh
rejected later told nobody.

## Fix

A refresh the server definitely rejects runs the same confirm-and-redirect as
the first load, and sign-in returns to the same page, hash routes included.
Network errors, server errors and proxy errors leave the session alone.

## How it was found

Live check of an account whose refresh token had been revoked.

## Prevention

Tests cover a rejection, an outage, a proxy error, being offline, another tab
winning the refresh and an anonymous visitor.

## Prior art

None found.
