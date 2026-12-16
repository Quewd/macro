---
pr: 0
title: "fix(email): every email leaves from one address and names only this app"
date: 2026-12-16
area: "email"
crates: ["ses_client", "invite_email", "models_email", "notification_service", "authentication_service", "github"]
paths:
  - "crates/ses_client/src/lib.rs"
  - "crates/ses_client/src/invite_user.rs"
  - "services/authentication_service/src/api/utils.rs"
  - "services/authentication_service/src/api/mobile_welcome_email.rs"
  - "crates/github/src/domain/service/sync.rs"
severity: user-facing
source: written
---

# fix(email): every email leaves from one address and names only this app

## Symptom

Emails came from an address on the old domain, gave the old support address,
and showed a broken logo. A relay that accepts one sender refused them. Links
back to the app could open the bare host or a developer's own machine.

## Root cause

Each caller passed its own sender, with a fallback built from a second
setting. The logo's address redirected to a page. Return links used the
configured origin without the app's path, and the task link posted on pull
requests ignored the configured origin.

## Fix

`ses_client` picks the sender, `MAIL_FROM_ADDRESS`, and sends nothing without
it. Callers can't pass one and `SENDER_BASE_ADDRESS` is gone. Return links go to the app's
path and the task link uses `AppServiceUrl`. That address also counts as
a sign-in sender, so programs still can't read codes sent from it.

## How it was found

Reading a delivered email on a single-host deployment.

## Prevention

Tests render every invitation, the digest and each sign-in email and fail on
the old domain, the old name or localhost.

## Prior art

None found.
