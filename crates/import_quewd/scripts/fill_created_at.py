#!/usr/bin/env python3
"""Adds quewd.com's own createdAt to file rows already linked into V2. Changes nothing else.

Reads a manifest snapshot (same file load_manifest.py reads; see
08_DOCS/proof/quewd-v2/cutover-import/manifest-snapshot.sql) and prints ONE SQL
transaction for psql. For each of OWNER's source 'quewd' file rows whose id is in the
manifest (organization ORG) and that has no createdAt yet, it merges
{"createdAt": <date>} into metadata. It never inserts, deletes, or touches
metadata.local or any other key, and a row that already has a createdAt is left alone.

Usage: python3 fill_created_at.py MANIFEST.jsonl.gz OWNER ORG [--dry-run] | psql -v ON_ERROR_STOP=1 ...
--dry-run ends the transaction with ROLLBACK, so the counts print and nothing is written.
"""
import csv, gzip, io, json, sys


def main(path, owner, org, dry_run=False):
    buf = io.StringIO()
    writer = csv.writer(buf)
    seen = 0
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        for line in fh:
            r = json.loads(line)
            if r["kind"] != "file" or r.get("org") != org or not r.get("createdAt"):
                continue
            seen += 1
            writer.writerow([f"file:{r['id']}", r["createdAt"]])
    q = lambda s: "'" + s.replace("'", "''") + "'"
    out = sys.stdout
    out.write("\\set ON_ERROR_STOP on\nBEGIN;\n")
    out.write("CREATE TEMP TABLE quewd_created (fid text PRIMARY KEY, at text NOT NULL) ON COMMIT DROP;\n")
    out.write("COPY quewd_created (fid, at) FROM STDIN WITH (FORMAT csv);\n")
    out.write(buf.getvalue())
    out.write("\\.\n")
    mine = f"foreign_entity_source = 'quewd' AND stored_for_id = {q(owner)} AND stored_for_auth_entity = 'user'"
    out.write(
        f"SELECT count(*) AS file_rows_of_owner, count(*) FILTER (WHERE metadata->>'createdAt' IS NOT NULL) AS already_dated, "
        f"count(*) FILTER (WHERE metadata->>'createdAt' IS NULL AND foreign_entity_id IN (SELECT fid FROM quewd_created)) AS would_fill "
        f"FROM foreign_entity WHERE {mine} AND foreign_entity_id LIKE 'file:%';\n"
    )
    out.write(
        "UPDATE foreign_entity f SET metadata = f.metadata || jsonb_build_object('createdAt', c.at) "
        f"FROM quewd_created c WHERE {mine.replace('foreign_entity_', 'f.foreign_entity_').replace('stored_for', 'f.stored_for')} "
        "AND f.foreign_entity_id = c.fid AND f.metadata->>'createdAt' IS NULL;\n"
    )
    out.write(
        f"SELECT count(*) FILTER (WHERE metadata->>'createdAt' IS NOT NULL) AS dated_after FROM foreign_entity WHERE {mine} AND foreign_entity_id LIKE 'file:%';\n"
    )
    out.write("ROLLBACK;\n" if dry_run else "COMMIT;\n")
    sys.stderr.write(json.dumps({"org": org, "manifest_files_with_date": seen, "dry_run": dry_run}) + "\n")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    if len(args) != 3:
        sys.exit(__doc__)
    main(*args, dry_run="--dry-run" in sys.argv[1:])
