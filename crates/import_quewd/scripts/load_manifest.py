#!/usr/bin/env python3
"""Link a quewd.com manifest snapshot into V2 (foreign_entity rows; no bytes copied).

The manifest is one read-only snapshot of the live database (see
08_DOCS/proof/quewd-v2/cutover-import/manifest-snapshot.sql): JSON lines of kind
meta / project / folder / file. This prints ONE SQL transaction for psql that
upserts a link row per project, folder and file of one organization, with the
same ids as the Rust sync (`ids::link_id`: UUIDv5(UUIDv5(OID, owner),
"quewd:<kind>:<id>")) and the same upsert as `PgLinkStore::apply`, so a later
sync updates these rows instead of adding twins.

In the same transaction it removes this owner's rows with source 'quewd' and
kind project, folder or file that the manifest no longer lists, so a folder or
file gone from quewd.com stops showing. It never touches another kind (brand,
task, ...), another source or another owner. It stops, and the whole
transaction rolls back, when more than 25 percent of those rows would go (and
always allows up to 5), the same rule as MASS_DELETE_PERCENT in src/sync.rs,
unless --allow-mass-delete is given. Every row records the organization
(metadata.org) of the manifest that wrote it. It refuses, changing nothing,
when a row to remove is not provably this organization's (another
organization's row, or one written before org was recorded); the error says how
many. --replace-organization allows that. The manifest must be one whole snapshot of
the organization; a partial one would remove what it leaves out.

Usage: python3 load_manifest.py MANIFEST.jsonl.gz OWNER ORG [--allow-mass-delete] [--replace-organization] | psql -v ON_ERROR_STOP=1 ...
"""
import csv, gzip, io, json, sys, uuid

SOURCE = "quewd"
# Kinds a manifest covers, hence the only kinds it may remove.
MANIFEST_KINDS = ("project", "folder", "file")
# Same rule as MASS_DELETE_PERCENT / MASS_DELETE_FLOOR in src/sync.rs.
MASS_DELETE_PERCENT = 25
MASS_DELETE_FLOOR = 5


def link_id(owner: str, kind: str, qid: str) -> uuid.UUID:
    ns = uuid.uuid5(uuid.NAMESPACE_OID, owner)
    return uuid.uuid5(ns, f"{SOURCE}:{kind}:{qid}")


def kind_of(mime):
    head = (mime or "").split("/")[0]
    return head if head in ("video", "image", "audio") else "document"


def main(path, owner, org, allow_mass_delete=False, replace_organization=False):
    meta, projects, folders, files = None, {}, {}, []
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        for line in fh:
            r = json.loads(line)
            k = r["kind"]
            if k == "meta":
                meta = r
            elif k == "project":
                projects[r["id"]] = r
            elif k == "folder":
                folders[r["id"]] = r
            elif k == "file":
                files.append(r)
    if meta is None or len(files) != meta["files"] or len({f["id"] for f in files}) != meta["files"]:
        sys.exit("manifest is not whole: file rows, unique ids and meta.files differ")

    mine = {pid: p for pid, p in projects.items() if p["org"] == org}
    my_folders = {fid: f for fid, f in folders.items() if f["projectId"] in mine}
    my_files = [f for f in files if f["org"] == org]

    def path_of(fid, seen=()):
        f = my_folders[fid]
        parent = f["parentId"]
        if parent and parent in my_folders and parent not in seen:
            return path_of(parent, seen + (fid,)) + "/" + f["name"]
        return mine[f["projectId"]]["name"] + "/" + f["name"]

    def where(f):
        # The Library folder a file shows in: its placement, else its folder, else its project's root.
        return f["parentId"] or f["folderId"] or f["projectId"]

    counts = {}
    for f in my_files:
        counts[where(f)] = counts.get(where(f), 0) + 1

    rows = []
    for p in mine.values():
        rows.append(("project", p["id"], {"name": p["name"], "brandId": p["brandId"]}))
        # A project is a top-level Library folder too (as list_library_folders shows it).
        rows.append(("folder", p["id"], {"name": p["name"], "path": p["name"], "fileCount": counts.get(p["id"], 0)}))
    for fid, f in my_folders.items():
        # parentId lets V2 tell two same-named folders apart (paths alone cannot).
        parent = f["parentId"] if f["parentId"] in my_folders else f["projectId"]
        rows.append(("folder", fid, {"name": f["name"], "path": path_of(fid), "parentId": parent, "fileCount": counts.get(fid, 0)}))
    for f in my_files:
        rows.append(("file", f["id"], {
            "name": f["name"], "type": kind_of(f["mime"]), "mime": f["mime"], "size": f["size"],
            "folderId": where(f), "projectId": f["projectId"], "linked": True,
            # Where the bytes are: V2 signs R2 links from these, not quewd.com.
            "bucket": f["bucket"], "key": f["key"],
            # quewd.com's own creation date (file.createdAt); never guessed.
            # Folders and files have no updated-at column there.
            **({"createdAt": f["createdAt"]} if f.get("createdAt") else {}),
        }))

    for _kind, _qid, md in rows:
        md["org"] = org  # which organization's manifest wrote the row (guards later removals)
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    for kind, qid, md in rows:
        w.writerow([str(link_id(owner, kind, qid)), f"{kind}:{qid}", json.dumps(md, ensure_ascii=False, separators=(",", ":"))])

    out = sys.stdout
    q = lambda s: "'" + s.replace("'", "''") + "'"
    out.write("\\set ON_ERROR_STOP on\nBEGIN;\n")
    out.write("CREATE TEMP TABLE quewd_manifest_rows (id uuid PRIMARY KEY, fid text NOT NULL, meta jsonb NOT NULL) ON COMMIT DROP;\n")
    out.write("COPY quewd_manifest_rows (id, fid, meta) FROM STDIN WITH (FORMAT csv);\n")
    out.write(buf.getvalue())
    out.write("\\.\n")
    q_kinds = ", ".join(q(k) for k in MANIFEST_KINDS)
    # Only this owner's manifest-kind rows from this source can ever be removed.
    ours = (
        f"stored_for_id = {q(owner)} AND stored_for_auth_entity = 'user' "
        f"AND foreign_entity_source = {q(SOURCE)} "
        f"AND split_part(foreign_entity_id, ':', 1) IN ({q_kinds})"
    )
    out.write(f"CREATE TEMP TABLE quewd_manifest_before ON COMMIT DROP AS SELECT count(*)::bigint AS n FROM foreign_entity WHERE {ours};\n")
    out.write(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) "
        f"SELECT id, fid, {q(SOURCE)}, meta, {q(owner)}, 'user' FROM quewd_manifest_rows "
        # The person's own edits (metadata.local: renames, moves, stars, Trash) survive a re-run.
        "ON CONFLICT (id) DO UPDATE SET metadata = EXCLUDED.metadata || CASE WHEN foreign_entity.metadata ? 'local' "
        "THEN jsonb_build_object('local', foreign_entity.metadata->'local') ELSE '{}'::jsonb END, updated_at = NOW() "
        "WHERE foreign_entity.stored_for_id = EXCLUDED.stored_for_id AND foreign_entity.foreign_entity_source = EXCLUDED.foreign_entity_source;\n"
    )
    out.write(f"CREATE TEMP TABLE quewd_manifest_gone ON COMMIT DROP AS SELECT id, metadata FROM foreign_entity WHERE {ours} AND id NOT IN (SELECT id FROM quewd_manifest_rows);\n")
    if not replace_organization:
        # A row to remove must be provably this organization's. Rows of another
        # organization, or written before the organization was recorded, go only
        # with --replace-organization.
        out.write(
            "DO $org$ DECLARE other bigint; unknown bigint; BEGIN "
            f"SELECT count(*) FILTER (WHERE g.metadata->>'org' IS DISTINCT FROM {q(org)}), "
            "count(*) FILTER (WHERE g.metadata->>'org' IS NULL) INTO other, unknown "
            "FROM quewd_manifest_gone g; "
            "IF other > 0 THEN "
            "RAISE EXCEPTION '% rows to remove belong to another organization or have no organization recorded (% of them lack it); "
            f"this manifest is organization %. Nothing was changed. Re-run with --replace-organization to remove them', other, unknown, {q(org)}; "
            "END IF; END $org$;\n"
        )
    if not allow_mass_delete:
        out.write(
            "DO $guard$ DECLARE gone bigint; before bigint; BEGIN "
            "SELECT count(*) INTO gone FROM quewd_manifest_gone; SELECT n INTO before FROM quewd_manifest_before; "
            f"IF gone > GREATEST(before * {MASS_DELETE_PERCENT} / 100, {MASS_DELETE_FLOOR}) THEN "
            "RAISE EXCEPTION 'refusing to remove % of % existing rows (more than "
            f"{MASS_DELETE_PERCENT} percent); the manifest may be partial. Re-run with --allow-mass-delete if it is whole', gone, before; "
            "END IF; END $guard$;\n"
        )
    out.write(f"DELETE FROM foreign_entity WHERE {ours} AND id IN (SELECT id FROM quewd_manifest_gone);\n")
    out.write("COMMIT;\n")
    sys.stderr.write(json.dumps({
        "manifest_taken_at": meta["taken_at"], "org": org, "projects": len(mine), "folders": len(my_folders),
        "files": len(my_files), "removes_absent_rows": True, "bytes": sum(f["size"] or 0 for f in my_files), "rows": len(rows),
    }) + "\n")


if __name__ == "__main__":
    flags = ("--allow-mass-delete", "--replace-organization")
    args = [a for a in sys.argv[1:] if a not in flags]
    if len(args) != 3:
        sys.exit(__doc__)
    main(*args, allow_mass_delete="--allow-mass-delete" in sys.argv[1:],
         replace_organization="--replace-organization" in sys.argv[1:])
