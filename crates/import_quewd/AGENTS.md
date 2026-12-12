# import_quewd

Reads quewd.com through its MCP server and keeps one link row per item
(`foreign_entity_source = "quewd"`, id `<kind>:<quewd id>`). Nothing is copied:
files stay in quewd.com's R2 and play from a signed URL fetched on open.

## Rules

- Read-only. `ReadOnlySource` refuses every tool not in `READ_TOOLS`; `WriteBack`
  is a setting that defaults OFF and refuses while off. No write tool is ever
  called by the reader or the sync.
- Row ids are `UUIDv5(owner, "quewd:<kind>:<id>")`: a second sync upserts the
  same rows, so reruns never duplicate. Rows for items that vanished are removed
  from the link table only; quewd.com is never touched.
- Never log tool answers or ids.

## Checks

- `cargo test -p import_quewd`

## Bulk import from a manifest snapshot

`scripts/load_manifest.py MANIFEST OWNER ORG | psql` links every project, folder and file of one org from a
read-only snapshot of quewd.com's database (stored in R2 `quewd-backups/quewd-app/manifest-*.jsonl.gz`).
Same row ids and upsert as the sync; never deletes. Proof: `08_DOCS/proof/quewd-v2/cutover-import/`.
