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

## Old review links (`/share/<token>`)

`GET /quewd/share/{token}` is public (anyone holding an old link, as on
quewd.com). It finds the link by the token's SHA-256 in `quewd_share_link`
(raw tokens are never stored) and signs each file through the person who
imported it. Unknown, expired or not-imported links answer 404 and the web
page says the link has moved. Load the table with `scripts/share-snapshot.sql`
(read-only, against the saved dump) then `scripts/load_shares.py | psql`.

## Bulk import from a manifest snapshot

`scripts/load_manifest.py MANIFEST OWNER ORG | psql` links every project, folder and file of one org from a
read-only snapshot of quewd.com's database (stored in R2 `quewd-backups/quewd-app/manifest-*.jsonl.gz`).
Same row ids and upsert as the sync; never deletes. Proof: `08_DOCS/proof/quewd-v2/cutover-import/`.

## Client portal (`/quewd/portal*`)

`POST /quewd/portal-links {brandId}` (owner) makes one live link per client and
revokes the old one plus every review link it opened (`quewd_portal_review`).
`GET /quewd/portal/{token}` and `POST /quewd/portal/{token}/review` are public:
they show and open only files inside the folder pinned on the link when it was
made (`Clients/<brand name>`, exact name, one level under Clients, never a slug).
No single folder of that name, another live client of the same name, or another
live link on that folder: 409, no link. Archiving the client, turning the link
off, or moving a file out of the folder closes its review links
(`portal::review_still_open`, checked by `review::guest_link` and the share
handler). Checks: `--test portal` (must-not-break tests).
