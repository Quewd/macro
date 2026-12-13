---
pr: 0
title: "fix(notification): emails can leave a stack whose LocalStack has no SES v2"
date: 2026-12-13
area: "notifications"
crates: ["quewd_aws_config", "notification_service", "authentication_service"]
paths:
  - "crates/quewd_aws_config/src/lib.rs"
severity: user-facing
source: written
---

# fix(notification): emails can leave a stack whose LocalStack has no SES v2

## Symptom

On a hosted stack backed by LocalStack, sign-in codes arrived by email but no
notification email ever did. The queue retried the same sends all day.

## Root cause

Both SES v2 clients used the shared AWS endpoint. LocalStack's community
edition answers SES v2 with 501, so every send failed and was retried.

## Fix

`SES_ENDPOINT` points only the SES v2 clients at another server.

## How it was found

Counting error lines by hour after a release.

## Prevention

Unit tests cover the switch: set, unset, and refused when it is not a URL.

## Prior art

`OBJECT_STORAGE_ENDPOINT` moves S3 off LocalStack the same way.
