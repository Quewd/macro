---
pr: 0
title: "fix(orders): checkout accepts the v2 host as a return page"
date: 2026-12-13
area: "orders"
crates: ["authentication_service"]
paths:
  - "services/authentication_service/src/api/user/orders.rs"
severity: user-facing
source: written
---

# fix(orders): checkout accepts the v2 host as a return page

## Symptom

Starting a checkout from the v2 web host answered 400 "returnUrl is not this app".

## Root cause

Checkout keeps its own list of web hosts. Sign-in's list had gained the v2
host; this one had not.

## Fix

The v2 host is in the checkout list.

## How it was found

Opening a checkout against the deployed stack after a release.

## Prevention

A unit test covers the host.

## Prior art

None found.
