---
pr: 0
title: "fix(agent_session): a resumed session puts its model back"
date: 2026-12-09
area: "agent_session"
crates:
  - "agent_session"
paths:
  - "crates/agent_session/src/domain/service.rs"
  - "crates/agent_session/src/domain/session/session.rs"
  - "crates/agent_session/src/domain/session/types.rs"
severity: user-facing
source: written
---

# fix(agent_session): a resumed session puts its model back

Local commits 79037001 and efb79a51, not yet a PR.

## Symptom

After the Quewd Desktop helper restarted, an existing DM with a Claude agent
set to Sonnet answered on Opus, and the session then showed Opus as its model.

## Root cause

The service only selected a model for a new ACP session
(`initial_model.filter(|_| acp_session_id.is_none())`). A resumed Claude Code
session starts on the user's own default model, and the log writer then
projected that default as the session's model.

## Fix

On resume or load the actor selects the session's stored model before the
first prompt, where the runtime takes models at all. A refusal on resume is
logged and the session carries on (a new session still stops), and the log
writer lets the user's next selection through after such a refusal.

## How it was found

Watching DMs answer after helper restarts on a paired Mac.

## Prevention

Session machine tests for resume with a model (confirmed and refused) and a
log writer test for a refused resume followed by a user selection.

## Prior art

None found.
