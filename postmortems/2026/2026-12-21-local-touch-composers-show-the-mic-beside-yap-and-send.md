---
pr: 0
title: "fix(web): touch composers show the mic beside Yap and Send"
date: 2026-12-21
area: "web"
crates:
  - "web"
paths:
  - "apps/web/src/features/agents-view/components/ChatComposer.tsx"
  - "apps/web/src/features/agents-view/components/mobile-composer/controls.tsx"
  - "apps/web/src/features/agents-view/components/mobile-composer/mobile-composer.css"
  - "apps/web/src/features/agents-view/browser-test/new-conversation.tsx"
  - "apps/web/src/features/agents-view/browser-test/composer-voice.touch.browser.e2e.ts"
severity: user-facing
source: written
---

# fix(web): touch composers show the mic beside Yap and Send

## Symptom

On phones the Home composer showed only Yap's wave with no dictation mic, and
the resting iQ composer pill showed no voice or send button at all. Desktop
shows the mic beside Yap (empty) or Send (typed).

## Root cause

In `ChatComposer.tsx` the full layout kept the mic inside a wrapper hidden on
touch until the editor had been focused once (`isTouchDevice() &&
!hasFocused()`), and the phone layout rendered its mic and end button only in
the controls row, which is hidden while the pill rests.

## Fix

The mic renders whenever the composer is open, on touch too. The resting pill
carries its own mic and Yap-or-Send group; that group cancels pointerdown and
mousedown so a press acts on its button instead of focusing it, which would
expand the pill and unmount the button before its click. The open controls row
renders its copy only when open, and the resting editor reserves room for the
group.

## How it was found

Live phone screenshots of Home, then a review of the resting pill that found
the lost mic press after the box had been opened once.

## Prevention

`composer-voice.touch.browser.e2e.ts` (phone and tablet) checks mic + Yap
empty and mic + Send typed on Home, the iQ accessory, a chat session and a
chat block, and presses Send and the mic on the resting pill after it was
opened and blurred, expecting one start and a running dictation.

## Prior art

- [#7383](https://github.com/macro-inc/macro/pull/7383): dropped the composer microphone on touch after accidental taps next to Send; the agents composers later brought it back with `allowTouch`, and this change shows it on touch from the start.
- [#6881](https://github.com/macro-inc/macro/pull/6881): earlier mic placement and touch dictation panel changes.
