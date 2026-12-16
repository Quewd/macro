---
pr: 0
title: "fix(agent): an agent reaches its own stack by a public name"
date: 2026-12-16
area: "agents"
crates: ["agent_egress"]
paths:
  - "crates/agent_egress/src/outbound/quewd_mcp.rs"
  - "crates/agent_egress/src/domain/model.rs"
severity: user-facing
source: written
---

# fix(agent): an agent reaches its own stack by a public name

## Symptom

On a single-host stack an agent could not use the built-in tools when their
server was configured by its https name: the call was refused as going to a
private address.

## Root cause

The exemption from the public-address check was given only to http addresses.
An https name that resolves to the host itself took the check meant for
servers people connect.

## Fix

The configured server is marked as part of the stack whatever its scheme,
still only with the local environment. Servers people connect keep the check.

## How it was found

Review before a release.

## Prevention

`the_configured_server_is_our_own_stack_whatever_its_scheme` covers http,
https and a deployment that gets no exemption.

## Prior art

None found.
