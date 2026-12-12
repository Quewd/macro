#!/usr/bin/env python3
"""Load quewd.com's review links (share-snapshot.sql output) into V2.

Reads JSON lines of kind "share" (token SHA-256 in hex, scope, title, expiry,
quewd file ids) and prints ONE SQL transaction for psql that upserts
quewd_share_link rows. Idempotent; never deletes. No raw token is ever read.

Usage: python3 load_shares.py manifest-shares.jsonl[.gz] | psql -v ON_ERROR_STOP=1 ...
"""
import gzip, json, sys

SCOPES = {"task", "project", "folder", "brand"}


def literal(text):
    return "'" + text.replace("'", "''") + "'"


def rows(path):
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as fh:
        for line in fh:
            r = json.loads(line)
            if r.get("kind") != "share" or r.get("scope") not in SCOPES:
                continue
            digest = r["sha256"]
            if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
                raise SystemExit("bad sha256 in snapshot")
            yield r


def main(path):
    out = ["BEGIN;"]
    count = 0
    for r in rows(path):
        files = "ARRAY[" + ",".join(literal(f) for f in r["files"] or []) + "]::text[]"
        expires = literal(r["expiresAt"]) + "::timestamptz" if r.get("expiresAt") else "NULL"
        out.append(
            "INSERT INTO quewd_share_link (token_sha256, scope, title, file_ids, expires_at) VALUES "
            f"(decode({literal(r['sha256'])}, 'hex'), {literal(r['scope'])}, {literal(r['title'] or '')}, {files}, {expires}) "
            "ON CONFLICT (token_sha256) DO UPDATE SET scope = EXCLUDED.scope, title = EXCLUDED.title, "
            "file_ids = EXCLUDED.file_ids, expires_at = EXCLUDED.expires_at;"
        )
        count += 1
    out.append("COMMIT;")
    print("\n".join(out))
    print(f"-- {count} share links", file=sys.stderr)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
