---
pr: 0
title: "fix(notification): invite links open the configured app"
date: 2026-12-16
area: "notifications"
crates: ["invite_email"]
paths:
  - "crates/invite_email/src/lib.rs"
severity: user-facing
source: written
---

# fix(notification): invite links open the configured app

## Symptom

On a single-host deployment, every link in an invitation email opened
`localhost`, so nobody invited could join.

## Root cause

`ENVIRONMENT=local` skipped the configured app URL and built a localhost link
from the dev server's port.

## Fix

Links always use `AppServiceUrl`. The local stack already sets its override to
the address its app is served on, and the default stays localhost.

## How it was found

Reading the link builder against a single-host deployment's settings.

## Prevention

A test renders both kinds of team invite with `ENVIRONMENT=local` and a
configured app URL.

## Prior art

None found.
