---
pr: 0
title: "fix(web): Explore posters load ahead of the scroll and stay reactive"
date: 2026-12-17
area: "web"
crates:
  - "web"
paths:
  - "apps/web/src/features/explore/components/loop-video.tsx"
  - "apps/web/src/features/explore/browser-test/explore.browser.e2e.ts"
severity: user-facing
source: written
---

# fix(web): Explore posters load ahead of the scroll and stay reactive

Local commit 38462b8f2, released on the live branch at 39c320a09; no pull request number.

## Symptom

Explore tiles showed empty frames while scrolling; posters appeared only after the tile was on screen.

## Root cause

The poster source was read once and only attached when the tile became visible, so it did not follow later changes and started loading late.

## Fix

The poster is a reactive value and loads ahead of the scroll position. A browser test covers both.

## How it was found

Measuring the Explore screen in a headless browser with throttled CPU and network.

## Prevention

The added Explore browser test fails when posters wait for visibility.

## Prior art

None found.
