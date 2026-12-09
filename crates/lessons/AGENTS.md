# lessons

The shared lessons store: what an agent tried, what went wrong and what to do
instead, scoped to a kind of task. The Quewd agent and the paired Claude Code
and Codex helpers read and write the same rows, per user. Eric sees and deletes
them in Settings.

Why not `memory`: that crate stores one privacy-reviewed document, saves nothing
without `TYPESAFE_API_KEY` (the judge fails closed) and says "never save
inferred preferences". A lesson is a per-failure record with counts, so it needs
its own table.

## How it learns

- A failed tool call is recorded by its host (`record_tool_failure`); Eric
  rejecting a reviewed call or refusing an approval is `record_rejection`.
  Agents add the fix with `RecordLesson` and say what happened with `RateLesson`.
- Repeats merge by fingerprint (scope + normalised error), never a second row.
- `rank.rs` is the whole policy: 3 confirmations and none against promote a
  lesson (loaded on every turn); 2 contradictions that outnumber confirmations
  retire it (kept for Settings, never loaded).
- Each turn loads at most `MAX_LOADED` lessons whose words overlap the request
  (`select_for_turn`), plus the promoted ones.

## Checks

- `cargo test -p lessons` (pure rules and the service over an in-memory repo).
- `cargo test -p lessons --lib pg_lessons_repo -- --ignored` runs the SQL
  against a migrated local database (`DATABASE_URL`).

## Gotchas

- Queries are runtime `sqlx::query`, not the `query!` macros, so there is no
  `.sqlx` cache entry to regenerate.
- Never record anything from the lessons tools themselves (a failing
  `RecordLesson` must not write a lesson about itself).
