---
pr: 0
title: "fix(email): connect Gmail when Google refuses the watch"
date: 2026-12-16
area: "email"
crates: ["email", "email_api_client", "email_service"]
paths:
  - "crates/email/src/domain/mailbox/connection/gmail.rs"
  - "crates/email/src/domain/mailbox/gmail_watches.rs"
  - "crates/email/src/outbound/mailbox_pg/gmail_watches.rs"
  - "services/email_service/src/mailbox_sync_worker.rs"
severity: user-facing
source: written
---

# fix(email): connect Gmail when Google refuses the watch

## Symptom

Connecting a Gmail inbox failed on a server without a Pub/Sub topic. No inbox
was saved and no mail synced, although the person had granted access.

## Root cause

Connecting took its first sync cursor from the watch registration, so a
refused watch ended the connect before the inbox was saved. Nothing else kept
Gmail fresh: there was no polling, and watches were renewed only by a
scheduled Lambda that a single-host deployment does not run.

## Fix

A refused watch falls back to the mailbox's current cursor, read from its
profile. A missing or revoked grant still fails the connect. The email workers
now keep `email_gmail_watches`: they register and renew watches, retry a
refused one hourly, and poll each inbox every 2 minutes without a watch or 10
minutes with one. A poll queues the same work a push notification does.

## How it was found

Reading the connect path against the settings of a single-host deployment.

## Prevention

Connection tests cover a refused watch and a revoked grant; service and
database tests cover the registration and polling schedule.

## Prior art

- pr7898: stop syncing links whose grant was revoked. Upkeep skips those.
