---
pr: 0
title: "The free plan named a model it does not give"
date: 2026-12-16
area: "billing"
crates: []
paths:
  - "apps/web/src/features/paywall/plans.ts"
severity: user-facing
source: written
---

# The free plan named a model it does not give

## Symptom

Billing said the free plan gives Haiku. The app gives Gemini 4 Hydrogen.

## Root cause

The plan copy is typed by hand and was not changed when the free model was.

## Fix

Both places name the real model.

## How it was found

Comparing the plan copy with the model a free account is given.

## Prevention

`features/paywall/free-model.test.ts` compares every place that names the free
model with the generated `FreeTierModel`.

## Prior art

None found for plan copy in `postmortems/`.
