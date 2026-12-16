---
pr: 0
title: "fix(teams): a failed invitation is reported and can be resent at once"
date: 2026-12-16
area: "teams"
crates: ["teams"]
paths:
  - "crates/teams/src/domain/team_service.rs"
  - "crates/teams/src/outbound/team_repo.rs"
  - "apps/web/src/lib/queries/team/teams.ts"
  - "apps/web/src/lib/queries/team/invites.ts"
severity: user-facing
source: written
---

# fix(teams): a failed invitation is reported and can be resent at once

## Symptom

When the invitation email could not be queued, the app still said the
invitation was sent, and inviting the same person again was refused as a
recent duplicate.

## Root cause

The invite row is written with its send time before the email goes out, and a
failed send was only logged.

## Fix

A failed send moves the invite's send time back past the resend interval and
the request answers with an error. Creating a team still succeeds and says
which part did not.

## How it was found

Review of the invitation path with an email service that refuses every send.

## Prevention

Service and repository tests fail the email and then resend the same invite;
web tests check both messages.

## Prior art

None found.
