---
pr: 0
title: "fix(billing): offer Business and Max only with prices of their own"
date: 2026-12-16
area: "billing"
crates: ["authentication_service"]
paths:
  - "services/authentication_service/src/api.rs"
  - "services/authentication_service/src/api/user/stripe/shared.rs"
severity: user-facing
source: written
---

# fix(billing): offer Business and Max only with prices of their own

## Symptom

A deployment with no real payment provider still offered the Business and Max
plans, and choosing one failed.

## Root cause

Only the PayPal plans were checked. Without PayPal every plan counted as sold,
even with no Stripe price set for it.

## Fix

Without PayPal, a plan is on sale only when its Stripe prices are set.

## How it was found

Review of the plan list with neither provider configured.

## Prevention

A test lists what is sold with each set of prices.

## Prior art

`2026-12-16-local-plans-without-payment-were-offered.md` covered PayPal only.
