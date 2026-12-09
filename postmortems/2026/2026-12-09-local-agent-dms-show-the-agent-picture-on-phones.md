---
pr: 0
title: "fix(inbox): agent DMs show the agent's picture on phones"
date: 2026-12-09
area: "inbox"
crates:
  - "apps/web"
paths:
  - "apps/web/src/features/next-soup/soup-view/views/inbox/inbox-card-layouts.tsx"
severity: user-facing
source: written
---

# fix(inbox): agent DMs show the agent's picture on phones

Local commit 2e197f28, not yet a PR.

## Symptom

On phones the Home list drew a "?" for DMs with an agent (Claude, ChatGPT);
the desktop sidebar showed the agent's logo for the same DMs.

## Root cause

`ChannelCardLayout` takes a DM's picture from the other human participant.
An agent DM has only the viewer as a participant (the agent is in
`botParticipants` / `agentDm`), so there was no sender and the avatar fell
back to "?". The desktop sidebar uses `ChannelIcon`, which reads `agentDm`.

## Fix

When a DM card has no sender to draw, it renders `ChannelIcon` for the
channel, the same icon the desktop sidebar uses. Person-to-person DMs and
group channels take the old path.

## How it was found

Phone screenshot of the Home list during agent pairing work.

## Prevention

None added: the inbox cards have no component test harness yet. Checked with
phone (390x844) and desktop (1440x900) screenshots and `tsc`.

## Prior art

- postmortems/2026/2026-05-11-pr3177-fix-avi-alignment-in-soup-use-avi-for-sidebar.md: same card avatar path, alignment only.
