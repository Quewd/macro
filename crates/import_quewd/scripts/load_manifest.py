#!/usr/bin/env python3
"""Link a quewd.com manifest snapshot into V2 (foreign_entity rows; no bytes copied).

The manifest is one read-only snapshot of the live database (see
08_DOCS/proof/quewd-v2/cutover-import/manifest-snapshot.sql): JSON lines of kind
meta / project / folder / file. This prints ONE SQL transaction for psql that
upserts a link row per project, folder and file of one organization, with the
same ids as the Rust sync (`ids::link_id`: UUIDv5(UUIDv5(OID, owner),
"quewd:<kind>:<id>")) and the same upsert as `PgLinkStore::apply`, so a later
sync updates these rows instead of adding twins. It never deletes a row.

Usage: python3 load_manifest.py MANIFEST.jsonl.gz OWNER ORG | psql -v ON_ERROR_STOP=1 ...
"""
import csv, gzip, io, json, sys, uuid

SOURCE = "quewd"


def link_id(owner: str, kind: str, qid: str) -> uuid.UUID:
    ns = uuid.uuid5(uuid.NAMESPACE_OID, owner)
    return uuid.uuid5(ns, f"{SOURCE}:{kind}:{qid}")


def kind_of(mime):
    head = (mime or "").split("/")[0]
    return head if head in ("video", "image", "audio") else "document"


def main(path, owner, org):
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
        rows.append(("folder", fid, {"name": f["name"], "path": path_of(fid), "fileCount": counts.get(fid, 0)}))
    for f in my_files:
        rows.append(("file", f["id"], {
            "name": f["name"], "type": kind_of(f["mime"]), "mime": f["mime"], "size": f["size"],
            "folderId": where(f), "projectId": f["projectId"], "linked": True,
            # Where the bytes are: V2 signs R2 links from these, not quewd.com.
            "bucket": f["bucket"], "key": f["key"],
        }))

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
    out.write(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) "
        f"SELECT id, fid, {q(SOURCE)}, meta, {q(owner)}, 'user' FROM quewd_manifest_rows "
        "ON CONFLICT (id) DO UPDATE SET metadata = EXCLUDED.metadata, updated_at = NOW() "
        "WHERE foreign_entity.stored_for_id = EXCLUDED.stored_for_id AND foreign_entity.foreign_entity_source = EXCLUDED.foreign_entity_source;\n"
    )
    out.write("COMMIT;\n")
    sys.stderr.write(json.dumps({
        "manifest_taken_at": meta["taken_at"], "org": org, "projects": len(mine), "folders": len(my_folders),
        "files": len(my_files), "bytes": sum(f["size"] or 0 for f in my_files), "rows": len(rows),
    }) + "\n")


if __name__ == "__main__":
    main(*sys.argv[1:4])
