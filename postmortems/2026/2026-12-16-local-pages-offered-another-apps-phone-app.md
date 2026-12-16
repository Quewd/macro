---
pr: 0
title: "fix(mobile): no page offers a phone app before there is one"
date: 2026-12-16
area: "mobile"
crates: []
paths:
  - "apps/web/src/lib/core/mobile/native-update-link.ts"
  - "apps/web/src/features/onboarding/components/desktop-handoff.tsx"
  - "apps/web/src/features/settings/Downloads.tsx"
severity: user-facing
source: written
---

# fix(mobile): no page offers a phone app before there is one

## Symptom

The last onboarding page on a phone and the Downloads settings sent people to
a store listing under the old name. The agent setup page linked to the old
SDK site.

## Root cause

The store listing and the links were kept when the app was renamed, though no
app was published under the new name.

## Fix

`MOBILE_APP_PUBLISHED` hides the store button, the QR codes, their settings
search entry and the desktop app's then empty Downloads page. The SDK link is
gone.

## How it was found

Walking through onboarding on a phone.

## Prevention

The browser test expects no link on that page; the settings search and agent
setup tests expect no phone app and no outside docs.

## Prior art

None found.
