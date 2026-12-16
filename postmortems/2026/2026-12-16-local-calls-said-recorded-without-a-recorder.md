---
pr: 0
title: "Calls said they were recorded on a server that cannot record"
date: 2026-12-16
area: "calls"
crates:
  - "call"
  - "document_storage_service"
paths:
  - "apps/web/src/features/call-settings"
severity: user-facing
source: written
---

# Calls said they were recorded on a server that cannot record

## Symptom

Settings showed **Record Qonnects** on, and calls showed the Recording pill, on
a server with no recording storage. No recording, transcript or summary
followed.

## Root cause

Recording needs all four `CALL_RECORDING_S3_*` settings. Without them the
server starts no recorder, but new calls still copied the owner's choice, which
is on by default, and the settings answer did not say recording was missing.

## Fix

`CallServiceImpl::without_recording` marks such a server. Its calls start with
recording off, and a call that began as recorded and outlives its recorder is
read as not recorded (`live_recording`). `GET`/`PUT /call/settings` answer
`recordingEnabled: false` with `recordingAvailable: false`, so an older app
shows the switch off too. The website also locks it. The saved choice is kept.

## Prevention

`a_server_that_cannot_record_starts_calls_unrecorded_and_says_so`,
`a_call_that_outlives_its_recorder_stops_saying_it_is_recorded`, and the browser
test "a server that cannot record never shows recording as on".
