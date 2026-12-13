---
pr: 0
title: "fix(agent_harness): lease renewals keep their connection out of a pool"
date: 2026-12-12
area: "agent_harness"
crates:
  - "agent_harness_service"
paths:
  - "services/agent_harness_service/src/harness_bindings.rs"
severity: user-facing
source: written
---

# fix(agent_harness): lease renewals keep their connection out of a pool

## Symptom

After one database socket went silent, every later lease renewal on that
replica could time out, and its live harnesses read offline until a restart.
`a_renewal_after_one_cut_off_by_a_silent_socket_extends_the_lease` failed
wherever the test database speaks TLS.

## Root cause

Renewals used a pool of one. sqlx pings a connection when it is returned, with
no bound. The earlier fix closed connections cut off mid-query, but a socket
that went silent during the ping after a successful renewal still held the only
slot for good. The test hit that ping only over TLS, where a ping is longer
than the 5 bytes it skips.

## Fix

`PgHarnessPresence` holds the one connection itself. A renewal takes it out and
puts it back only when it finished, so a failed or cut-off renewal drops it and
the next one connects again. Nothing is pinged.

## How it was found

The failing test, with each forwarded packet logged.

## Prevention

The existing test now passes with and without TLS.

## Prior art

- `2026-11-20-pr11543-give-lease-renewals-their-own-connection.md`: added the
  pool of one.
- `2026-08-26-pr5932-ping-runtime-websockets-and-drop-dead-ones.md`: the same
  kind of silent socket on websockets.
