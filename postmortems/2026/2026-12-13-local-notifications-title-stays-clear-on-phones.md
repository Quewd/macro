---
pr: 0
title: "fix(web): the Notifications title stays clear on phones"
date: 2026-12-13
area: "notifications"
crates: []
paths:
  - "apps/web/src/components/app/split-layout/componentRegistry.tsx"
severity: user-facing
source: written
---

# fix(web): the Notifications title stays clear on phones

## Symptom

On phones the Notifications title, menu button and filters looked washed out.

## Root cause

The page draws its own title row and the fade beneath it. It was registered as
owning its layout only on desktop, so on touch the pane shell drew a second
fade above the whole page, title included.

## Fix

Notifications owns its layout on touch too, like the other pages with their
own title row.

## How it was found

Comparing every page at phone size side by side.

## Prevention

None automated; the phone screenshots are the check.

## Prior art

None found.
