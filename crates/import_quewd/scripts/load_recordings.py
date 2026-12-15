#!/usr/bin/env python3
"""Copy quewd.com recordings and READY transcripts into V2 as imported calls (call_entities, created_via 'import').

Same contract as load_chat.py (read its docstring): one SQL transaction on stdout, deterministic ids
(UUIDv5 of owner and legacy id), ON CONFLICT DO NOTHING, ledger in foreign_entity (source 'quewd-recording'),
--dry-run, --plan, --rollback.

  load_recordings.py SNAPSHOT_DIR OWNER_V2_ID [--batch NAME] [--dry-run|--plan|--rollback]

Access: every imported call gets a PRIVATE SharePermission (no link share, no team share) and one entity_access row,
the owner. Nobody else gets access, so access is the same or narrower than legacy; nothing widens.
The video file is NOT linked: V2 reads imported calls' media from call_entity_recordings and nothing in the code base
writes or plays that for quewd.com files, and legacy keys live in quewd.com's own storage. The call shows title, time,
duration and transcript. The legacy recording id (external_id), legacy file id and the Assets link-row id are kept in the source metadata, so a later playback step needs no re-import.
"""
import json, os, sys, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from load_chat import lit, read, ts  # noqa: E402

SOURCE = "quewd-recording"
MAX_WORDS, MAX_GAP = 30, 1.0


def lid(owner, kind, qid):
    return str(uuid.uuid5(uuid.uuid5(uuid.NAMESPACE_OID, owner), f"quewd:rec-{kind}:{qid}"))


def segments(words):
    out, cur, last_end = [], [], None
    for w in words or []:
        if cur and (len(cur) >= MAX_WORDS or (last_end is not None and w["start"] - last_end > MAX_GAP)):
            out.append(cur); cur = []
        cur.append(w); last_end = w["end"]
    if cur: out.append(cur)
    return [{"seq": i, "content": " ".join(x["text"] for x in seg).strip(),
             "start_ms": max(0, round(seg[0]["start"] * 1000)),
             "end_ms": max(0, round(seg[-1]["end"] * 1000))} for i, seg in enumerate(out)]


def load(d, owner):
    meta = read(d, "rec-meta.jsonl")[0]
    recs, trs = read(d, "rec-recordings.jsonl"), read(d, "rec-transcripts.jsonl")
    if (len(recs), len(trs)) != (meta["recordings"], meta["transcripts"]):
        sys.exit("snapshot is not whole: row counts differ from meta")
    calls, tr_rows, seg_rows = [], [], []
    for r in recs:
        start = ts(r["createdAt"])
        dur = int(round((r["durationSec"] or 0) * 1000))
        calls.append({"id": lid(owner, "call", r["id"]), "legacy": r["id"], "share": lid(owner, "share", r["id"]),
                      "title": r["title"] or "Recording", "started_at": start, "duration_ms": dur,
                      "meta": {"legacyKind": r["recKind"], "mime": r["mime"], "legacyFileId": r["fileId"],
                               # the Assets link row the cutover import made for this file (same id as load_manifest.py)
                               "assetLinkId": str(uuid.uuid5(uuid.uuid5(uuid.NAMESPACE_OID, owner), f"quewd:file:{r['fileId']}")) if r["fileId"] else None}})
    cid = {r["id"]: lid(owner, "call", r["id"]) for r in recs}
    for t in trs:
        if t["recordingId"] not in cid: sys.exit("transcript for a recording outside the snapshot")
        tid = lid(owner, "transcript", t["id"])
        tr_rows.append({"id": tid, "call_id": cid[t["recordingId"]], "language": t["language"], "legacy": t["id"]})
        for s in segments(t["words"]):
            seg_rows.append({"transcript_id": tid, "call_id": cid[t["recordingId"]], **s})
    return {"call": calls, "transcript": tr_rows, "segment": seg_rows}


def q(s): return "'" + s.replace("'", "''") + "'"


def import_sql(rows, owner, batch):
    o, b = q(owner), q(batch)
    return f"""BEGIN;
SET LOCAL statement_timeout = '120s';
WITH src AS (SELECT * FROM jsonb_to_recordset({lit(rows['call'])}::jsonb) AS x(id uuid, legacy text, share text, title text, started_at timestamptz, duration_ms bigint, meta jsonb)),
-- only calls that do not exist yet get a share permission, an access row and a source row
fresh AS (SELECT s.* FROM src s WHERE NOT EXISTS (SELECT 1 FROM call_entities c WHERE c.id = s.id)),
sp AS (INSERT INTO "SharePermission" (id, "linkShare", "linkShareAccessLevel") SELECT share, NULL, NULL FROM fresh ON CONFLICT (id) DO NOTHING RETURNING id),
ins AS (INSERT INTO call_entities (id, user_id, title, created_via, started_at, ended_at, duration_ms, share_permission_id)
  SELECT id, {o}, title, 'import', started_at, started_at + (duration_ms || ' milliseconds')::interval, duration_ms, share FROM fresh RETURNING id),
acc AS (INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level)
  SELECT id, 'call', {o}, 'user', 'owner' FROM ins RETURNING 1),
srcrow AS (INSERT INTO call_entity_sources (call_id, user_id, namespace, provider, object_type, external_id, synced_at, metadata)
  SELECT f.id, {o}, 'quewd-legacy', 'macro', 'recording', f.legacy, now(), f.meta FROM fresh f JOIN ins ON ins.id = f.id RETURNING 1),
led AS (INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity)
  SELECT f.id, 'call:' || f.legacy, '{SOURCE}', jsonb_build_object('batch', {b}::text, 'sharePermissionId', f.share), {o}, 'user'
  FROM fresh f JOIN ins ON ins.id = f.id ON CONFLICT (id) DO NOTHING)
SELECT 'calls_inserted' AS what, count(*) AS n FROM ins;
WITH src AS (SELECT * FROM jsonb_to_recordset({lit(rows['transcript'])}::jsonb) AS x(id uuid, call_id uuid, language text, legacy text)),
ins AS (INSERT INTO call_entity_transcripts (call_id, id, language, provider, started_at)
  SELECT s.call_id, s.id, s.language, 'macro', c.started_at FROM src s JOIN call_entities c ON c.id = s.call_id
  WHERE NOT EXISTS (SELECT 1 FROM call_entity_transcripts t WHERE t.call_id = s.call_id AND t.id = s.id) RETURNING call_id, id),
led AS (INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity)
  SELECT s.id, 'transcript:' || s.legacy, '{SOURCE}', jsonb_build_object('batch', {b}::text, 'callId', s.call_id::text), {o}, 'user'
  FROM ins JOIN src s ON s.id = ins.id ON CONFLICT (id) DO NOTHING)
SELECT 'transcripts_inserted' AS what, count(*) AS n FROM ins;
-- segments only for transcripts this run created (a re-run leaves existing transcripts alone)
WITH src AS (SELECT * FROM jsonb_to_recordset({lit(rows['segment'])}::jsonb) AS x(transcript_id uuid, call_id uuid, seq int, content text, start_ms bigint, end_ms bigint)),
ins AS (INSERT INTO call_entity_transcript_segments (call_id, transcript_id, sequence_num, speaker_label, content, start_ms, end_ms)
  SELECT s.call_id, s.transcript_id, s.seq, NULL, s.content, s.start_ms, s.end_ms FROM src s
  WHERE EXISTS (SELECT 1 FROM foreign_entity f WHERE f.id = s.transcript_id AND f.foreign_entity_source = '{SOURCE}' AND f.metadata->>'batch' = {b}::text)
    AND NOT EXISTS (SELECT 1 FROM call_entity_transcript_segments x WHERE x.call_id = s.call_id AND x.transcript_id = s.transcript_id AND x.sequence_num = s.seq)
  RETURNING 1)
SELECT 'segments_inserted' AS what, count(*) AS n FROM ins;
COMMIT;
"""


def plan_sql(rows):
    ids = lambda k: lit([r["id"] for r in rows[k]])
    return f"""BEGIN READ ONLY;
SELECT 'calls_in_snapshot' AS what, {len(rows['call'])} AS n, (SELECT count(*) FROM call_entities WHERE id::text IN (SELECT jsonb_array_elements_text({ids('call')}::jsonb))) AS already_in_v2
UNION ALL SELECT 'transcripts_in_snapshot', {len(rows['transcript'])}, (SELECT count(*) FROM call_entity_transcripts WHERE id::text IN (SELECT jsonb_array_elements_text({ids('transcript')}::jsonb)));
ROLLBACK;
"""


def rollback_sql(owner, batch):
    o = q(owner)
    b = f"AND f.metadata->>'batch' = {q(batch)}" if batch else ""
    return f"""BEGIN;
CREATE TEMP TABLE led ON COMMIT DROP AS SELECT f.id, split_part(f.foreign_entity_id, ':', 1) AS kind, f.metadata AS md FROM foreign_entity f
  WHERE f.foreign_entity_source = '{SOURCE}' AND f.stored_for_id = {o} {b};
SELECT 'ledger_rows' AS what, count(*) AS n FROM led;
-- a call stays when V2 users added anything to it (a discussion message, or a transcript this import did not write)
CREATE TEMP TABLE del_call ON COMMIT DROP AS SELECT c.id FROM call_entities c JOIN led ON led.kind = 'call' AND led.id = c.id
  WHERE NOT EXISTS (SELECT 1 FROM comms_messages m WHERE m.parent_entity_type = 'call' AND m.parent_entity_id = c.id::text)
    AND NOT EXISTS (SELECT 1 FROM call_entity_transcripts t WHERE t.call_id = c.id AND NOT EXISTS (SELECT 1 FROM led l WHERE l.kind = 'transcript' AND l.id = t.id))
    AND NOT EXISTS (SELECT 1 FROM entity_access a WHERE a.entity_id = c.id AND NOT (a.source_id = {o} AND a.source_type = 'user'));
WITH d AS (DELETE FROM entity_access a WHERE a.entity_type = 'call' AND a.entity_id IN (SELECT id FROM del_call) RETURNING 1) SELECT 'access_rows_deleted' AS what, count(*) AS n FROM d;
WITH d AS (DELETE FROM call_entities c WHERE c.id IN (SELECT id FROM del_call) RETURNING 1) SELECT 'calls_deleted' AS what, count(*) AS n FROM d;
WITH d AS (DELETE FROM "SharePermission" sp USING led l WHERE l.kind = 'call' AND l.id IN (SELECT id FROM del_call) AND sp.id = l.md->>'sharePermissionId'
    AND NOT EXISTS (SELECT 1 FROM call_entities c WHERE c.share_permission_id = sp.id) RETURNING 1) SELECT 'share_permissions_deleted' AS what, count(*) AS n FROM d;
SELECT 'calls_kept' AS what, count(*) AS n FROM led WHERE kind = 'call' AND id NOT IN (SELECT id FROM del_call);
DELETE FROM foreign_entity f USING led l WHERE f.id = l.id AND (
     (l.kind = 'call' AND l.id IN (SELECT id FROM del_call))
  OR (l.kind = 'transcript' AND NOT EXISTS (SELECT 1 FROM call_entity_transcripts t WHERE t.id = l.id)));
COMMIT;
"""


def main(argv):
    flags = [a for a in argv[1:] if a.startswith("--")]
    args = [a for a in argv[1:] if not a.startswith("--")]
    batch = "recording-cutover"
    if "--batch" in argv:
        batch = argv[argv.index("--batch") + 1]; args = [a for a in args if a != batch]
    if len(args) != 2: sys.exit(__doc__)
    d, owner = args
    if "--rollback" in flags:
        sys.stdout.write(rollback_sql(owner, batch if "--batch" in argv else None)); return
    rows = load(d, owner)
    if "--dry-run" in flags:
        for k, v in rows.items(): print(f"{k}: {len(v)}")
        return
    sys.stdout.write(plan_sql(rows) if "--plan" in flags else import_sql(rows, owner, batch))


if __name__ == "__main__":
    main(sys.argv)
