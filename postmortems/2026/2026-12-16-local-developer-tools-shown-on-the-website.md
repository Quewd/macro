---
pr: 0
title: "Developer tools shown on the website"
date: 2026-12-16
area: "billing"
crates: []
paths:
  - "apps/web/src/features/usage"
severity: user-facing
source: written
---

# Developer tools shown on the website

## Symptom

Settings > Usage showed a "Developer tools" section to everyone on the website.

## Root cause

The section was shown for `DEV_MODE_ENV`, and the website is served from a
development-mode build.

## Fix

`showsDeveloperTools` also needs the page to be open on the computer that
serves it, and not in the desktop app.

## How it was found

Looking at every settings screen on the website.

## Prevention

`features/usage/core/developer-tools.test.ts`.

## Prior art

The tab title had the same cause: `envTitlePrefix` ignores the build mode on
the public hosts.
