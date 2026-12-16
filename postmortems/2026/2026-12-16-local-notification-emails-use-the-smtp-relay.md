---
pr: 0
title: "fix(notification): invite emails leave through the SMTP relay"
date: 2026-12-16
area: "notifications"
crates: ["ses_client", "notification_service"]
paths:
  - "crates/ses_client/src/send_email_smtp.rs"
  - "services/notification_service/src/email_transport.rs"
  - "apps/web/src/lib/queries/team/invites.ts"
severity: user-facing
source: written
---

# fix(notification): invite emails leave through the SMTP relay

## Symptom

On a deployment without SES, no notification email ever left, team invites
included, while the page said "Invitation sent".

## Root cause

Sign-in email could go over SMTP, but `notification_service` only knew SES v2.
Every send failed and was retried. The page reported success as soon as the
email was queued. The sign-in service also sent from a fixed address, which a
relay with one verified sender refuses.

## Fix

Both services send through one `SmtpRelay` when `SMTP_HOST` is set, from
`MAIL_FROM_ADDRESS` when that is set. Invite messages say the email is being
sent, and the invite link is offered next to them.

## How it was found

Comparing each email path with what a single-host deployment runs.

## Prevention

Tests send through an in-process relay that refuses every other sender, and
check each invite message.

## Prior art

`SES_ENDPOINT` points the SES clients at another server; the deployment had
none that speaks SES v2.
