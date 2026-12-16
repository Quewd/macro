---
pr: 0
title: "fix(connectors): keep connected MCP servers on public addresses"
date: 2026-12-16
area: "connectors"
crates: ["connectors", "agent_egress", "agent_harness_service", "xtask_local"]
paths:
  - "crates/connectors/src/outbound/guarded_http/address_policy.rs"
  - "crates/agent_egress/src/outbound/forwarder.rs"
  - "crates/agent_egress/src/outbound/actor_mcp.rs"
severity: user-facing
source: written
---

# fix(connectors): keep connected MCP servers on public addresses

## Symptom

On a single-host deployment, an MCP server address typed by a user could name
a private service on the same network. None is known to have been used.

## Root cause

`ENVIRONMENT=local` alone turned the public-address check off, on the
assumption that only a developer's machine runs with it. A single-host
deployment does too.

## Fix

Private addresses take `ENVIRONMENT=local` and the new development switch
`ALLOW_PRIVATE_MCP_ADDRESSES=true`, which only the generated local stack sets.
Quewd's own MCP and preview servers sit on that private network, so their
calls are marked where the deployment's configuration addresses them, and only
marked calls skip the check.

## How it was found

Reading the address policy against a single-host deployment's settings.

## Prevention

Policy tests cover every environment with and without the switch. Egress tests
refuse a private address for a user's server and reach it for our own.

## Prior art

None found.
