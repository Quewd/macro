---
pr: 0
title: "fix(onboarding): the team step can be skipped"
date: 2026-12-16
area: "onboarding"
crates: []
paths:
  - "apps/web/src/features/onboarding/views/team-step.tsx"
severity: user-facing
source: written
---

# fix(onboarding): the team step can be skipped

## Symptom

Someone signing up with a work address could not pass the team step without
creating a team. Its name was already filled in from the address, so pressing
on created a team the person had not named.

## Root cause

The create form was the only state of the step without a way past it. The
prefilled name is intended: it comes from the address's domain. An emptied
name was already refused.

## Fix

The form offers "Skip for now", as the step's other states do.

## How it was found

Walking sign-up with a work address.

## Prevention

A flow test empties the name, expects no team to be created, and skips.

## Prior art

None found.
