---
pr: 0
title: "fix(billing): no text sells a plan that is not on sale"
date: 2026-12-16
area: "billing"
crates: []
paths:
  - "apps/web/src/lib/core/constant/PaywallState.tsx"
  - "apps/web/src/lib/i18n/locales/en/settings-agents.ts"
severity: user-facing
source: written
---

# fix(billing): no text sells a plan that is not on sale

## Symptom

Paywalls and the agent key field asked for Premium or Max while Max was not
for sale.

## Root cause

The texts named the plans instead of following the catalog.

## Fix

They ask for a paid plan.

## How it was found

Review before a release.

## Prevention

The agent settings test checks the new wording. Plan names belong to the
catalog's cards.

## Prior art

None found.
