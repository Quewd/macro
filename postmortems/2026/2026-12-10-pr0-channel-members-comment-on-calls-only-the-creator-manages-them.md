---
pr: 0
title: "fix(calls): channel members comment on calls; the creator and their team admins manage them"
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
  - "apps/web/src/features/channel/Call/use-toggle-share-with-team.ts"
  - "apps/web/src/features/block-call/primitives/can-manage-call.ts"
  - "apps/web/src/components/app/split-layout/components/SplitFileMenu.tsx"
severity: user-facing
source: written
---

# fix(calls): channel members comment on calls; the creator and their team admins manage them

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

A new call grants its channel Comment (view and comment); Edit comes only from
an explicit share. Delete and rename (REST, entity mutations, the update tool)
reach the service for any viewer, which admits the call's Owner (its creator)
and an owner or admin of the creator's team. Link, channel and team sharing
stay the Owner's. The transcript edit stays at Edit, which channel members no
longer hold. The team-memory toggle takes any viewer, then admits only the
creator and members of the creator's team. The web app hides each control from
anyone the server would refuse. A migration lowers existing own-channel Edit
grants on calls to Comment; it only touches `edit` rows, so it is run again
once every backend instance is on the new code, catching calls an old
instance created mid-rollout.

## How it was found

Code review of call permissions ahead of giving clients limited access.

## Prevention

Repository tests pin the channel grant to Comment and the creator to Owner and
cover the teammate and team-admin checks; the downgrade migration runs twice
on the real schema (real migrator, seeded Edit rows); service tests cover
delete, rename and reshare for a team admin and an outside member, and the
toggle for an outside member and a teammate; router tests pin each route's
required permission; web tests cover hiding the toggle from outside members.

## Prior art

- `2026-04-21-pr2743-entity-access-for-call-record-routes.md`: moved call-record
  routes from a channel role to access levels (`ViewAccessLevel`), the receipt
  model this change tightens.
- `2026-12-04-pr14041-load-and-manage-saved-sharing-permissions.md`: owner-only
  read of a call's saved sharing policy, the same owner gate now applied to
  writes.
