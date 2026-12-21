---
pr: 0
title: "fix(web): resting phone pill shows a long draft as one line"
date: 2026-12-21
area: "web"
crates:
  - "web"
paths:
  - "apps/web/src/features/agents-view/components/mobile-composer/mobile-composer.css"
  - "apps/web/src/features/agents-view/browser-test/composer-voice.touch.browser.e2e.ts"
severity: user-facing
source: written
---

# fix(web): resting phone pill shows a long draft as one line

## Symptom

On the iQ phone composer at rest, a long draft showed a 2-3 px sliver of its
second line at the pill's bottom edge.

## Root cause

At rest the editor row is clipped to a fixed `max-h-9` while the draft keeps
wrapping, so the next line box straddles the clip edge. Line breaks, lists,
code blocks and extra paragraphs start new lines the same way.

## Fix

At rest the draft is flattened to one line: every block renders inline, the
root does not wrap and ends in an ellipsis, line breaks hide (their words
keep a space) and blocks are separated by a space. Nothing is hidden with
`display: none`, so a caret placed on reopening always lands on visible text.
The open composer is unchanged.

## How it was found

A live phone screenshot of a long draft at rest; a review then found the
first-paragraph-only clamp still cut line breaks and lists.

## Prevention

`composer-voice.touch.browser.e2e.ts` measures every text line box against the
pill's visible text area for a long sentence, two paragraphs, a line break, a
list and a leading blank line: none cut, exactly one line visible, text clear
of the mic, and the whole draft back when opened.

## Prior art

- `2026-12-21-local-touch-composers-show-the-mic-beside-yap-and-send.md`: added the resting pill's mic and Send group whose width the editor reserves.
