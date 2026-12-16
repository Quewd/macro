---
pr: 0
title: "fix(onboarding): an emailed code resumes after the slides"
date: 2026-12-16
area: "onboarding"
crates: []
paths:
  - "apps/web/src/features/onboarding/primitives/flow-storage.ts"
  - "apps/web/src/features/auth/primitives/email-login.ts"
severity: user-facing
source: written
---

# fix(onboarding): an emailed code resumes after the slides

## Symptom

Signing up with an emailed code went back to "Make Quewd yours" and repeated
the slides the visitor had just walked.

## Root cause

Onboarding resumes at the work step only when the saved draft is marked as
authenticating. Google and Microsoft sign-up set the mark before leaving the
page; the emailed code never did.

## Fix

Sign-up marks the draft just before the code is checked. Marking it after the
answer is too late: the session can change first, and onboarding reads the
draft as soon as it does.

## How it was found

Walking sign-up with an emailed code on a server with no provider set up.

## Prevention

A browser test walks the slides, signs up with a code, with and without a
provider, and expects the work step.

## Prior art

None found.
