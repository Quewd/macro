---
pr: 0
title: "fix(web): the iOS press haptic no longer steals focus from the editor"
date: 2026-12-19
area: "web"
crates:
  - "apps/web"
paths:
  - "apps/web/src/lib/core/util/pressFeedback.ts"
  - "apps/web/src/features/agents-view/components/mobile-composer/send.tsx"
severity: user-facing
source: written
---

# fix(web): the iOS press haptic no longer steals focus from the editor

Local branch `claude/phone-apps`, 2026-12-19.

## Symptom

On iOS, the first tap on Send in an iQ composer did nothing: the keyboard
dropped, the box collapsed, the typed text stayed, no message was sent. A second
tap sent it. Seen in the store app on the simulator while checking App Review
paths.

## Root cause

Press feedback buzzes on iOS by clicking a hidden label that toggles a
`switch` checkbox. iOS focuses the checkbox on that click. With the keyboard up,
that blurred the editor (focusout with the checkbox as relatedTarget), the
keyboard dropped, the composer collapsed and the Send button moved before its
own click landed. Console log from the simulator: `send pointerdown`, then
`focusout DIV <input type="checkbox" switch>`, and no click.

## Fix

`tapSwitch` records the focused element and puts focus back on it right after
the click. Send also cancels pointer/mouse down so the press never moves focus.
The same haptic ran for every button, so any button tapped with the keyboard up
benefits.

## How it was found

A native UI test pressed Send once and saw nothing; a console capture of the
simulator webview showed the focus move; failing-first tests in
`pressFeedback.test.ts` (focus stays in the editor) and
`mobile-composer/send.test.tsx` (pointer down is cancelled).
