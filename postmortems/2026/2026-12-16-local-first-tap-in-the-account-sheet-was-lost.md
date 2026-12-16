---
pr: 0
title: "fix(mobile): the first tap in a sheet opened over the menu counts"
date: 2026-12-16
area: "mobile"
crates: []
paths:
  - "apps/web/src/components/app/mobile/drawer-dismiss.ts"
severity: user-facing
source: written
---

# fix(mobile): the first tap in a sheet opened over the menu counts

## Symptom

On phones, the first tap on Log out, Settings or any other row of the account
sheet did nothing. The second tap worked.

## Root cause

The account sheet opens over the menu. The menu took a tap in the sheet as a
tap outside itself, closed, and swallowed the rest of that tap. Dialogs were
already exempt; other sheets were not.

## Fix

A tap inside any other open sheet no longer dismisses the drawer under it.

## How it was found

Live phone walk: the first tap failed every time.

## Prevention

A phone browser test taps each row of a sheet opened over the menu.

## Prior art

`edde6bbc6` made the same exception for dialogs.
