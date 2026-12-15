#!/usr/bin/env python3
"""Copy quewd.com chat (channels, members, messages, likes) into V2's comms tables.

Same pattern as load_manifest.py: input is a read-only snapshot made by chat-snapshot.sql; output is ONE SQL
transaction for psql. Nothing here connects to a database.

  load_chat.py SNAPSHOT_DIR OWNER_V2_ID [--batch NAME]            real import SQL (additive)
  load_chat.py SNAPSHOT_DIR OWNER_V2_ID --dry-run                 counts only (no SQL, no text)
  load_chat.py SNAPSHOT_DIR OWNER_V2_ID --plan                    read-only SQL: how many ids are already in V2
  load_chat.py SNAPSHOT_DIR OWNER_V2_ID --rollback [--batch NAME] SQL that removes only rows this import created

Rules
- Additive and idempotent: every row id is UUIDv5(UUIDv5(OID, owner), "quewd:chat-<kind>:<legacy id>"), inserted with
  ON CONFLICT DO NOTHING. A second run inserts nothing. Existing V2 rows are never updated.
- Ledger: each row actually inserted gets a foreign_entity row, source 'quewd-chat', foreign_entity_id
  '<kind>:<legacy id>' (the stable legacy id), metadata.batch. Rollback deletes exactly the ledgered rows
  (a channel only when nothing but ledgered messages was in it; newer V2 messages are never deleted).
- Access stays as in legacy: a channel is private to the people who were its members (macro|<email>), the
  owner is the importing user. Messages of channels the owner was not a member of are not in the snapshot.
- Authors: a legacy user becomes macro|<email>; no user (bot, guest, system) becomes the system bot with the
  legacy name kept in imported_author. Message text only appears in the SQL on stdout, never in logs.
"""
import json, os, sys, uuid
from collections import defaultdict

SOURCE = "quewd-chat"
SYSTEM_BOT = "bot|00000000-0000-0000-0000-000000005759"


def link_id(owner: str, kind: str, qid: str) -> str:
    ns = uuid.uuid5(uuid.NAMESPACE_OID, owner)
    return str(uuid.uuid5(ns, f"quewd:chat-{kind}:{qid}"))


def user_id(email: str) -> str:
    return f"macro|{email.strip().lower()}"


def ts(v):
    if not v:
        return None
    v = str(v).replace(" ", "T")
    return v if (v.endswith("Z") or "+" in v[10:] or "-" in v[10:]) else v + "Z"


def read(d, name):
    out = []
    with open(os.path.join(d, name), encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


def load(d, owner):
    meta = read(d, "chat-meta.jsonl")[0]
    channels = read(d, "chat-channels.jsonl")
    members = read(d, "chat-members.jsonl")
    messages = read(d, "chat-messages.jsonl")
    likes = read(d, "chat-likes.jsonl")
    if (len(channels), len(messages), len(likes)) != (meta["channels"], meta["messages"], meta["likes"]):
        sys.exit("snapshot is not whole: row counts differ from meta")
    if len({c["id"] for c in channels}) != len(channels) or len({m["id"] for m in messages}) != len(messages):
        sys.exit("snapshot has duplicate ids")

    by_ch = defaultdict(list)
    for m in members:
        by_ch[m["channelId"]].append(m)
    ch_ids = {c["id"] for c in channels}

    ch_rows, part_rows = [], []
    for c in channels:
        ms = by_ch[c["id"]]
        # V2 direct messages need exactly two people and no name; a 1-person legacy DM stays a named private chat.
        dm = c["type"] in ("DM", "GROUP_DM") and len({m["email"] for m in ms}) == 2
        cid = link_id(owner, "channel", c["id"])
        ch_rows.append({
            "id": cid, "legacy": c["id"], "type": "direct_message" if dm else "private",
            "name": None if dm else (c["name"] or "Imported chat"), "created_at": ts(c["createdAt"]), "owner": owner,
        })
        seen = set()
        for m in ms:
            uid = user_id(m["email"])
            if uid in seen:
                continue
            seen.add(uid)
            part_rows.append({"id": link_id(owner, "participant", f'{c["id"]}:{m["email"].lower()}'),
                              "legacy": f'{c["id"]}:{m["email"].lower()}', "channel_id": cid, "user_id": uid,
                              "role": "owner" if uid == owner else "member", "joined_at": ts(c["createdAt"])})
        if owner not in seen:  # the owner always has access to what they import
            part_rows.append({"id": link_id(owner, "participant", f'{c["id"]}:{owner}'),
                              "legacy": f'{c["id"]}:{owner}', "channel_id": cid, "user_id": owner,
                              "role": "owner", "joined_at": ts(c["createdAt"])})

    parent_of = {m["id"]: m["parentId"] for m in messages}

    def root(mid):
        seen = set()
        while parent_of.get(mid) and mid not in seen:
            seen.add(mid)
            mid = parent_of[mid]
        return mid

    order = defaultdict(int)
    msg_rows = []
    for m in sorted(messages, key=lambda x: (x["createdAt"], x["id"])):
        if m["channelId"] not in ch_ids:
            sys.exit("message in a channel outside the snapshot")
        order[m["channelId"]] += 1
        cid = link_id(owner, "channel", m["channelId"])
        if m["authorEmail"]:
            sender, author = user_id(m["authorEmail"]), None
        else:
            sender, author = SYSTEM_BOT, (m["authorName"] or "Quewd")
        r = root(m["id"]) if m["parentId"] else None
        msg_rows.append({
            "id": link_id(owner, "message", m["id"]), "legacy": m["id"], "channel_id": cid,
            "thread_id": link_id(owner, "message", r) if r and r != m["id"] else None,
            "sender": sender, "author": author, "content": m["body"] or "", "created_at": ts(m["createdAt"]),
            "edited_at": ts(m["editedAt"]), "order": order[m["channelId"]],
            "meta": {"source": "quewd", "legacyMessageId": m["id"]},
        })
    msg_rows.sort(key=lambda x: (x["thread_id"] is not None))  # roots first (FK is deferred anyway)
    mid_of = {r["legacy"]: r["id"] for r in msg_rows}
    like_rows = []
    for l in likes:
        if l["messageId"] in mid_of:
            lk = f'{l["messageId"]}:{l["email"].lower()}:{l["emoji"]}'
            like_rows.append({"id": link_id(owner, "like", lk), "legacy": lk, "message_id": mid_of[l["messageId"]],
                              "user_id": user_id(l["email"]), "emoji": l["emoji"]})
    return {"channel": ch_rows, "participant": part_rows, "message": msg_rows, "like": like_rows}


def lit(obj):
    s = json.dumps(obj, ensure_ascii=False)
    tag = "j"
    while f"${tag}$" in s:
        tag += "x"
    return f"${tag}$" + s + f"${tag}$"


LEDGER = (
    "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) "
    "SELECT s.id, '{kind}:' || s.legacy, '" + SOURCE + "', jsonb_build_object('batch', {batch}::text, 'v2Id', ins.id::text), "
    "{owner}, 'user' FROM ins JOIN src s ON s.id = ins.{key} ON CONFLICT (id) DO NOTHING"
)

CHANNEL_SQL = """WITH src AS (SELECT * FROM jsonb_to_recordset({data}::jsonb) AS x(id uuid, legacy text, type text, name text, created_at timestamptz, owner text)),
ins AS (INSERT INTO comms_channels (id, name, channel_type, created_at, updated_at, owner_id)
  SELECT id, name, type::comms_channel_type, created_at, created_at, owner FROM src ON CONFLICT (id) DO NOTHING RETURNING id),
led AS ({ledger})
SELECT 'channels_inserted' AS what, count(*) AS n FROM ins;"""

PART_SQL = """WITH src AS (SELECT * FROM jsonb_to_recordset({data}::jsonb) AS x(id uuid, legacy text, channel_id uuid, user_id text, role text, joined_at timestamptz)),
ins AS (INSERT INTO comms_channel_participants (channel_id, role, user_id, joined_at)
  SELECT s.channel_id, s.role::comms_participant_role, s.user_id, s.joined_at FROM src s
  WHERE EXISTS (SELECT 1 FROM comms_channels c WHERE c.id = s.channel_id)
    AND NOT EXISTS (SELECT 1 FROM comms_channel_participants p WHERE p.channel_id = s.channel_id AND p.user_id = s.user_id)
  RETURNING channel_id, user_id),
led AS (INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity)
  SELECT s.id, 'participant:' || s.legacy, '""" + SOURCE + """', jsonb_build_object('batch', {batch}::text, 'channelId', ins.channel_id::text, 'userId', ins.user_id),
         {owner}, 'user' FROM ins JOIN src s ON s.channel_id = ins.channel_id AND s.user_id = ins.user_id ON CONFLICT (id) DO NOTHING),
-- mark imported history as already seen so no unread badge appears; same id as the ledger row so rollback is exact
act AS (INSERT INTO comms_activity (id, user_id, channel_id, viewed_at, interacted_at)
  SELECT s.id, s.user_id, s.channel_id, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') FROM ins JOIN src s ON s.channel_id = ins.channel_id AND s.user_id = ins.user_id
  ON CONFLICT (user_id, channel_id) DO NOTHING)
SELECT 'participants_inserted' AS what, count(*) AS n FROM ins;"""

MSG_SQL = """WITH src AS (SELECT * FROM jsonb_to_recordset({data}::jsonb) AS x(id uuid, legacy text, channel_id uuid, thread_id uuid, sender text, author text,
  content text, created_at timestamptz, edited_at timestamptz, "order" bigint, meta jsonb)),
ins AS (INSERT INTO comms_messages (id, parent_entity_type, parent_entity_id, thread_id, sender_id, imported_author, content, created_at, updated_at, edited_at, import_metadata, import_order)
  SELECT id, 'channel', channel_id::text, thread_id, sender, author, content, created_at, coalesce(edited_at, created_at), (edited_at AT TIME ZONE 'UTC'), meta, "order"
  FROM src s WHERE EXISTS (SELECT 1 FROM comms_channels c WHERE c.id = s.channel_id) ON CONFLICT (id) DO NOTHING RETURNING id),
led AS ({ledger})
SELECT 'messages_inserted' AS what, count(*) AS n FROM ins;"""

LIKE_SQL = """WITH src AS (SELECT * FROM jsonb_to_recordset({data}::jsonb) AS x(id uuid, legacy text, message_id uuid, user_id text, emoji text)),
ins AS (INSERT INTO comms_reactions (message_id, emoji, user_id, created_at)
  SELECT s.message_id, s.emoji, s.user_id, now() FROM src s
  WHERE EXISTS (SELECT 1 FROM comms_messages m WHERE m.id = s.message_id)
    AND NOT EXISTS (SELECT 1 FROM comms_reactions r WHERE r.message_id = s.message_id AND r.user_id = s.user_id AND r.emoji = s.emoji)
  RETURNING message_id, user_id, emoji),
led AS (INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity)
  SELECT s.id, 'like:' || s.legacy, '""" + SOURCE + """', jsonb_build_object('batch', {batch}::text), {owner}, 'user'
  FROM ins JOIN src s ON s.message_id = ins.message_id AND s.user_id = ins.user_id AND s.emoji = ins.emoji ON CONFLICT (id) DO NOTHING)
SELECT 'likes_inserted' AS what, count(*) AS n FROM ins;"""


def import_sql(rows, owner, batch):
    q = lambda s: "'" + s.replace("'", "''") + "'"
    ctx = {"owner": q(owner), "batch": q(batch)}
    out = ["BEGIN;", "SET LOCAL statement_timeout = '120s';"]
    out.append(CHANNEL_SQL.format(data=lit(rows["channel"]),
                                  ledger=LEDGER.format(kind="channel", key="id", **ctx), **{}))
    out.append(PART_SQL.format(data=lit(rows["participant"]), **ctx))
    out.append(MSG_SQL.format(data=lit(rows["message"]), ledger=LEDGER.format(kind="message", key="id", **ctx)))
    out.append(LIKE_SQL.format(data=lit(rows["like"]), **ctx))
    out.append("COMMIT;")
    return "\n".join(out) + "\n"


def plan_sql(rows):
    ids = lambda k: lit([r["id"] for r in rows[k]])
    return f"""BEGIN READ ONLY;
SELECT 'channels_in_snapshot' AS what, {len(rows['channel'])} AS n, (SELECT count(*) FROM comms_channels WHERE id::text IN (SELECT jsonb_array_elements_text({ids('channel')}::jsonb))) AS already_in_v2
UNION ALL SELECT 'messages_in_snapshot', {len(rows['message'])}, (SELECT count(*) FROM comms_messages WHERE id::text IN (SELECT jsonb_array_elements_text({ids('message')}::jsonb)))
UNION ALL SELECT 'participants_in_snapshot', {len(rows['participant'])}, (SELECT count(*) FROM foreign_entity WHERE foreign_entity_source = '{SOURCE}' AND id::text IN (SELECT jsonb_array_elements_text({ids('participant')}::jsonb)))
UNION ALL SELECT 'likes_in_snapshot', {len(rows['like'])}, (SELECT count(*) FROM foreign_entity WHERE foreign_entity_source = '{SOURCE}' AND id::text IN (SELECT jsonb_array_elements_text({ids('like')}::jsonb)));
ROLLBACK;
"""


def rollback_sql(owner, batch):
    q = lambda s: "'" + s.replace("'", "''") + "'"
    b = f"AND f.metadata->>'batch' = {q(batch)}" if batch else ""
    L = lambda kind: f"f.foreign_entity_source = '{SOURCE}' AND f.stored_for_id = {q(owner)} AND f.foreign_entity_id LIKE '{kind}:%' {b}"
    return f"""BEGIN;
SELECT 'ledger_rows' AS what, count(*) AS n FROM foreign_entity f WHERE f.foreign_entity_source = '{SOURCE}' AND f.stored_for_id = {q(owner)} {b};
-- 1 messages (reactions go with them); only ledgered ids
WITH d AS (DELETE FROM comms_messages m USING foreign_entity f WHERE {L('message')} AND f.id = m.id RETURNING 1)
SELECT 'messages_deleted' AS what, count(*) AS n FROM d;
-- 2 reactions that were added to messages that stay (none today) are removed by their ledger rows
WITH d AS (DELETE FROM comms_reactions r USING foreign_entity f WHERE {L('like')} AND f.metadata->>'messageId' = r.message_id::text AND f.metadata->>'userId' = r.user_id AND f.metadata->>'emoji' = r.emoji RETURNING 1)
SELECT 'likes_deleted' AS what, count(*) AS n FROM d;
-- 3 activity rows and participants this import added
DELETE FROM comms_activity a USING foreign_entity f WHERE {L('participant')} AND f.id = a.id;
WITH d AS (DELETE FROM comms_channel_participants p USING foreign_entity f WHERE {L('participant')} AND f.metadata->>'channelId' = p.channel_id::text AND f.metadata->>'userId' = p.user_id RETURNING 1)
SELECT 'participants_deleted' AS what, count(*) AS n FROM d;
-- 4 channels this import created, only when nothing else lives in them now
WITH d AS (DELETE FROM comms_channels c USING foreign_entity f WHERE {L('channel')} AND f.id = c.id
  AND NOT EXISTS (SELECT 1 FROM comms_messages m WHERE m.parent_entity_type = 'channel' AND m.parent_entity_id = c.id::text)
  AND NOT EXISTS (SELECT 1 FROM comms_channel_participants p WHERE p.channel_id = c.id)
  RETURNING 1)
SELECT 'channels_deleted' AS what, count(*) AS n FROM d;
DELETE FROM foreign_entity f WHERE f.foreign_entity_source = '{SOURCE}' AND f.stored_for_id = {q(owner)} {b};
COMMIT;
"""


def main(argv):
    args = [a for a in argv[1:] if not a.startswith("--")]
    flags = [a for a in argv[1:] if a.startswith("--")]
    batch = "chat-cutover"
    if "--batch" in argv:
        batch = argv[argv.index("--batch") + 1]
        args = [a for a in args if a != batch]
    if len(args) != 2:
        sys.exit(__doc__)
    d, owner = args
    if "--rollback" in flags:
        sys.stdout.write(rollback_sql(owner, batch if "--batch" in argv else None))
        return
    rows = load(d, owner)
    if "--dry-run" in flags:
        for k, v in rows.items():
            print(f"{k}: {len(v)}")
        return
    if "--plan" in flags:
        sys.stdout.write(plan_sql(rows))
        return
    sys.stdout.write(import_sql(rows, owner, batch))


if __name__ == "__main__":
    main(sys.argv)
