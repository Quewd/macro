---
pr: 0
title: "fix(explore): a link to Explore opens Explore while the session renews"
date: 2026-12-12
area: "explore"
crates: []
paths:
  - "apps/web/src/features/explore/route-views.tsx"
severity: user-facing
source: written
---

# fix(explore): a link to Explore opens Explore while the session renews

## Symptom

Opening or reloading `/app/explore` signed in landed on Home.

## Root cause

A load whose access token has expired reads as signed out until the refresh
answers. `withAuth` drew `OpenPublicExplore` for that moment, which replaced
the address with the root. The root then saw a signed-in viewer and opened
their default page; the Explore address was gone.

## Fix

With the login marker present, `OpenPublicExplore` goes to
`/welcome?next=/explore`, as every other signed-in page does, and comes back
once the session answers. Visitors without the marker still get the public
landing.

## How it was found

Opening the address cold in a browser and logging each address change.

## Prevention

`route-views.test.tsx` covers a renewing session.

## Prior art

None found.
