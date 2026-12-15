#!/usr/bin/env python3
"""Scratch-DB tests for load_chat.py with a synthetic snapshot (no real data).
Usage: PGSCRATCH="psql -h HOST -p PORT -U postgres -X -At -d DB" python3 test_load_chat.py
Needs a throwaway Postgres loaded with V2's migrations. Never point it at a real database."""
import json, os, shlex, subprocess, sys, tempfile, uuid
HERE = os.path.dirname(os.path.abspath(__file__))
PSQL = shlex.split(os.environ["PGSCRATCH"])
OWNER = "macro|owner@example.com"
L = lambda k, i: str(uuid.uuid5(uuid.uuid5(uuid.NAMESPACE_OID, OWNER), f"quewd:chat-{k}:{i}"))
fails = []


def sql(q):
    r = subprocess.run(PSQL + ["-v", "ON_ERROR_STOP=1", "-c", q], capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr)
    return r.stdout.strip()


def run(stdin):
    r = subprocess.run(PSQL + ["-v", "ON_ERROR_STOP=1"], input=stdin, capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr)
    return r.stdout


def loader(d, *flags):
    return subprocess.run([sys.executable, "-I", os.path.join(HERE, "load_chat.py"), d, OWNER, *flags],
                          capture_output=True, text=True, check=True).stdout


def reset():
    sql("delete from comms_channels; delete from comms_activity; delete from foreign_entity where foreign_entity_source='quewd-chat'")


def check(name, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + name + (f" {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)


def snapshot():
    d = tempfile.mkdtemp()
    ts = "2026-01-01 10:00:00"
    ch = [{"kind": "channel", "id": c, "type": "PROJECT", "name": "n" + c, "archived": False, "createdAt": ts} for c in ("c1", "c2")]
    mem = [{"kind": "member", "channelId": c, "userId": "u", "email": "owner@example.com", "name": "o"} for c in ("c1", "c2")]
    mem.append({"kind": "member", "channelId": "c1", "userId": "u2", "email": "other@example.com", "name": "p"})
    def m(i, c, parent=None, t="10:00:01"):
        return {"kind": "message", "id": i, "channelId": c, "parentId": parent, "authorEmail": "owner@example.com",
                "authorName": "o", "guest": False, "body": "x " + i, "createdAt": f"2026-01-01 {t}", "editedAt": None}
    msgs = [m("m1", "c1"), m("m2", "c1", "m1", "10:00:02"), m("m3", "c1", "gone", "10:00:03"), m("m4", "c2", t="10:00:04")]
    likes = [{"kind": "like", "messageId": "m1", "email": "other@example.com", "emoji": "+1"}]
    meta = {"kind": "meta", "channels": 2, "messages": 4, "likes": 1}
    for name, rows in (("channels", ch), ("members", mem), ("messages", msgs), ("likes", likes), ("meta", [meta])):
        open(f"{d}/chat-{name}.jsonl", "w").write("\n".join(json.dumps(r) for r in rows) + "\n")
    return d


d = snapshot()
# T4 orphan reply becomes top-level
reset(); run(loader(d))
check("orphan reply is top-level", sql(f"select thread_id is null from comms_messages where id='{L('message','m3')}'") == "t")
check("real reply keeps its thread", sql(f"select thread_id::text from comms_messages where id='{L('message','m2')}'") == L('message', 'm1'))
# T1 like ledger carries what rollback matches; rollback reports the like deleted
check("like ledger has message/user/emoji", sql("select count(*) from foreign_entity where foreign_entity_source='quewd-chat' and foreign_entity_id like 'like:%' and metadata ? 'messageId' and metadata ? 'userId' and metadata ? 'emoji'") == "1")
out = run(loader(d, "--rollback"))
check("rollback counts the like", "likes_deleted|1" in out, out.replace("\n", " "))
# T2 kept channel keeps participants and ledger
reset(); run(loader(d))
sql(f"insert into comms_messages(id,parent_entity_type,parent_entity_id,sender_id,content) values (gen_random_uuid(),'channel','{L('channel','c2')}','macro|native@example.com','native')")
run(loader(d, "--rollback"))
check("kept channel stays", sql(f"select count(*) from comms_channels where id='{L('channel','c2')}'") == "1")
check("kept channel keeps participants", sql(f"select count(*) from comms_channel_participants where channel_id='{L('channel','c2')}'") == "1")
check("kept channel keeps ledger", sql(f"select count(*) from foreign_entity where foreign_entity_source='quewd-chat' and id='{L('channel','c2')}'") == "1")
check("other channel removed", sql(f"select count(*) from comms_channels where id='{L('channel','c1')}'") == "0")
# T3 native reply inside an imported thread, and native reaction on an imported message
reset(); run(loader(d))
sql(f"insert into comms_messages(id,thread_id,parent_entity_type,parent_entity_id,sender_id,content) values (gen_random_uuid(),'{L('message','m1')}','channel','{L('channel','c1')}','macro|native@example.com','native reply')")
sql(f"insert into comms_reactions(message_id,emoji,user_id,created_at) values ('{L('message','m4')}','tada','macro|native@example.com',now())")
run(loader(d, "--rollback"))
check("native reply survives", sql("select count(*) from comms_messages where content='native reply'") == "1")
check("thread root of native reply kept", sql(f"select count(*) from comms_messages where id='{L('message','m1')}'") == "1")
check("native reaction survives", sql("select count(*) from comms_reactions where emoji='tada'") == "1")
check("message with native reaction kept", sql(f"select count(*) from comms_messages where id='{L('message','m4')}'") == "1")
check("unrelated imported message removed", sql(f"select count(*) from comms_messages where id='{L('message','m3')}'") == "0")
# idempotent
reset(); run(loader(d)); out = run(loader(d))
check("second run inserts nothing", all(l.endswith("|0") for l in out.split() if "inserted" in l), out)
reset()
print("FAILED: " + ", ".join(fails) if fails else "ALL PASS"); sys.exit(1 if fails else 0)
