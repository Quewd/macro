---
pr: 0
title: "fix(web): a signed-in page load no longer bounces through /welcome"
date: 2026-12-21
area: "web"
crates: []
paths:
  - "apps/web/src/lib/service-clients/service-storage/crm-access-cache.ts"
  - "apps/web/src/lib/service-clients/service-storage/crm-access-cache.test.ts"
severity: user-facing
source: written
---

# fix(web): a signed-in page load no longer bounces through /welcome

## Symptom

Loading Home or Tasks signed in drew the page, swapped to the onboarding
frame at `/welcome?next=/home`, then drew the page again about half a second
later. Home's layout shift (CLS 0.13 desktop, 0.11 phone) came from that
second mount.

## Root cause

When the first CRM access proof of a page differs from the mirrored hint, the
CRM access cache retires every TanStack query snapshot. That included the
user-info query. For one tick it was pending and not fetching with no data,
which `deriveIsAuthenticated` reads as signed out, so `withAuth` sent the page
to sign-in; the welcome page found the session and sent it back.

## Fix

The retirement keeps the signed-in identity query (`retiresOnCrmAccessChange`).
It holds no CRM data; every other query is still retired.

## How it was found

Logging each address change and the user-info query's cache events during a
cold load in a production build.

## Prevention

`crm-access-cache.test.ts` asserts the retirement matcher keeps the identity
query.

## Prior art

`2026-12-12-local-explore-links-open-explore-while-a-session-renews.md` (same
`/welcome?next=` bounce, different cause).
