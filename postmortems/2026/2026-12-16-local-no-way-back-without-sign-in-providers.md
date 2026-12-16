---
pr: 0
title: "fix(auth): offer only the sign-in options that exist"
date: 2026-12-16
area: "auth"
crates: []
paths:
  - "apps/web/src/features/auth/views/auth-view.tsx"
  - "apps/web/src/features/auth/auth.tsx"
severity: user-facing
source: written
---

# fix(auth): offer only the sign-in options that exist

## Symptom

On a server with no provider set up, the email form offered "Back to sign-in
options", which led nowhere. Agent sign-up offered Google even when Google was
not set up.

## Root cause

The email form always drew the button. Agent sign-up never read which
providers the server has set up, so it used the default of showing Google.

## Fix

The button shows only while a provider is offered, and agent sign-up reads the
same provider list as sign-in.

## How it was found

Walking sign-up on a server with no provider set up.

## Prevention

View tests and the sign-up browser test cover a server with no provider.

## Prior art

None found.
