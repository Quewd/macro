---
pr: 0
title: "fix(calls): channel members comment on calls; only the creator manages them"
date: 2026-12-10
area: "calls"
crates:
  - "call"
  - "macro_db_client"
paths:
  - "crates/call/src/outbound/pg_call_repo.rs"
  - "crates/call/src/domain/ports.rs"
  - "crates/call/src/domain/service.rs"
  - "crates/call/src/domain/entity_mutation.rs"
  - "crates/call/src/inbound/axum_router.rs"
  - "crates/call/src/inbound/toolset/update_call_record.rs"
  - "crates/macro_db_client/migrations/20261210125848_downgrade_call_channel_edit_grants.sql"
severity: user-facing
source: written
---

# fix(calls): channel members comment on calls; only the creator manages them

Not yet opened as a pull request (local branch); the number is filled in when it is.

## Symptom

Any member of the channel a call was made in, including an outside guest in a
private channel or DM, could delete the call's recording and transcript, rename
it, make it public by link, rename transcript speakers, and flip whether a live
call enters team memory.

## Root cause

`create_call` granted the call's channel Edit (both the `entity_access` row and
`ChannelSharePermission`), and the grant outlived the call. Delete, PATCH
(rename and all sharing), the transcript edit, and the team-memory toggle all
required only Edit, and the delete path had no creator check.

## Fix

A new call grants its channel Comment (view and comment); Edit comes only from an explicit share. Delete, PATCH, the rename/reshare/delete
entity mutations, and the update tool require the call's Owner (its creator).
The transcript edit stays at Edit, which channel members no longer hold. The
team-memory toggle takes any viewer, then admits only the creator and members
of the creator's team. A migration lowers existing own-channel Edit grants on
calls to Comment.

## How it was found

Code review of call permissions ahead of giving clients limited access.

## Prevention

Repository tests pin the channel grant to Comment and the creator to Owner and
cover the teammate check; router tests pin each route's required permission;
service tests cover the toggle for an outside member and a teammate; a
migration test runs the downgrade on a minimal schema.

## Prior art

- `2026-04-21-pr2743-entity-access-for-call-record-routes.md`: moved call-record
  routes from a channel role to access levels (`ViewAccessLevel`), the receipt
  model this change tightens.
- `2026-12-04-pr14041-load-and-manage-saved-sharing-permissions.md`: owner-only
  read of a call's saved sharing policy, the same owner gate now applied to
  writes.
