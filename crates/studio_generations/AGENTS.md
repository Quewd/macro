# studio_generations

Studio's History: each person's generated pictures (and later clips and
voices), newest first, plus the Assets folder Studio saves copies into. Served
by agent_harness_service's cognition API next to `/images/generate`.

## Gotchas

- Every read and write is scoped by the caller's `user_id` in SQL; a row of
  another person answers 404, never 403, so ids are not probeable.
- `POST /studio/generations/image` is the only writer of rows: it runs the
  admitted image service, then records. Clients never post URLs.
- Assets copies are made by the web app (DSS upload), which then links the
  document with `PATCH`.

## Checks

- `cargo test -p studio_generations --features inbound,postgres` (`SQLX_OFFLINE` unset).
