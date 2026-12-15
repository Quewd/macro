#!/usr/bin/env python3
"""Scratch-DB tests for load_recordings.py (synthetic snapshot). PGSCRATCH as in test_load_chat.py; the scratch DB needs
a User row for OWNER. Never point at a real database."""
import json, os, shlex, subprocess, sys, tempfile, uuid
HERE = os.path.dirname(os.path.abspath(__file__))
PSQL = shlex.split(os.environ["PGSCRATCH"])
OWNER = os.environ.get("OWNER", "macro|ericgrundhoefer@icloud.com")
L = lambda k, i: str(uuid.uuid5(uuid.uuid5(uuid.NAMESPACE_OID, OWNER), f"quewd:rec-{k}:{i}"))
fails = []
def sql(q):
    r = subprocess.run(PSQL + ["-v", "ON_ERROR_STOP=1", "-c", q], capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr)
    return r.stdout.strip()
def run(s):
    r = subprocess.run(PSQL + ["-v", "ON_ERROR_STOP=1"], input=s, capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr)
    return r.stdout
def loader(d, *f): return subprocess.run([sys.executable, "-I", os.path.join(HERE, "load_recordings.py"), d, OWNER, *f], capture_output=True, text=True, check=True).stdout
def check(n, c, extra=""):
    print(("ok   " if c else "FAIL ") + n + ("" if c else " " + extra))
    if not c: fails.append(n)
def reset(): sql("delete from call_entities; delete from foreign_entity where foreign_entity_source='quewd-recording'")

d = tempfile.mkdtemp()
recs = [{"kind": "recording", "id": i, "title": "t" + i, "recKind": "QAPTURE", "createdAt": "2026-01-01 10:00:00", "fileId": "f" + i, "mime": "video/webm", "durationSec": 5} for i in ("r1", "r2")]
words = [{"start": 0.0, "end": 0.5, "text": "a"}, {"start": 0.6, "end": 1.0, "text": "b"}, {"start": 4.0, "end": 4.5, "text": "c"}]
trs = [{"kind": "transcript", "id": "t1", "recordingId": "r1", "language": "en", "startedAt": None, "words": words}]
for n, rows in (("recordings", recs), ("transcripts", trs), ("meta", [{"kind": "meta", "recordings": 2, "transcripts": 1}])):
    open(f"{d}/rec-{n}.jsonl", "w").write("\n".join(json.dumps(r) for r in rows) + "\n")
reset(); run(loader(d)); out = run(loader(d))
check("second run inserts nothing", all(x.endswith("|0") for x in out.split() if "inserted" in x), out)
check("gap splits transcript into 2 segments", sql("select count(*) from call_entity_transcript_segments") == "2")
check("calls are private", sql("select count(*) from call_entities c join \"SharePermission\" s on s.id=c.share_permission_id where s.\"linkShare\" is null and s.team_share_access_level is null") == "2")
check("only owner has access", sql(f"select count(*) from entity_access where entity_type='call' and not (source_id='{OWNER}' and access_level='owner')") == "0")
check("source metadata keeps legacy file id and asset link id", sql("select count(*) from call_entity_sources where metadata->>'legacyFileId' like 'f%' and metadata->>'assetLinkId' is not null") == "2")
# native discussion message in call r1 survives rollback; r2 is removed
sql(f"insert into comms_messages(id,parent_entity_type,parent_entity_id,sender_id,content) values ('{L('call','r1')}','call','{L('call','r1')}','{OWNER}','native')")
run(loader(d, "--rollback"))
check("call with native discussion kept", sql(f"select count(*) from call_entities where id='{L('call','r1')}'") == "1")
check("its ledger kept", sql(f"select count(*) from foreign_entity where id='{L('call','r1')}'") == "1")
check("untouched call removed", sql(f"select count(*) from call_entities where id='{L('call','r2')}'") == "0")
sql("delete from comms_messages where content='native'"); reset()
print("FAILED: " + ", ".join(fails) if fails else "ALL PASS"); sys.exit(1 if fails else 0)
