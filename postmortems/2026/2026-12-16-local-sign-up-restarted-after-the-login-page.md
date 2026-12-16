---
pr: 0
title: "fix(auth): signing in from the login page resumes a started sign-up"
date: 2026-12-16
area: "auth"
crates: []
paths:
  - "apps/web/src/features/auth/auth.tsx"
severity: user-facing
source: written
---

# fix(auth): signing in from the login page resumes a started sign-up

## Symptom

Someone who walked the sign-up slides, went to the login page and signed in
there with a new address saw the slides again.

## Root cause

Only the sign-up page marked the saved progress as signing in.

## Fix

The login page marks it too. Nothing changes without saved progress, and the
native apps still skip it.

## How it was found

Review before a release.

## Prevention

The sign-in browser fixture now resumes on both pages, as the app does.

## Prior art

None found.
