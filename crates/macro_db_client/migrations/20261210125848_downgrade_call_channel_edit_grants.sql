-- Channel members view and comment on the calls made in their channel; Edit
-- comes only from an explicit share. The call's creator (its Owner) reshares
-- it; the creator or an owner or admin of the creator's team renames or
-- deletes it. Calls used to grant their own channel
-- Edit, so lower those grants to Comment: the
-- `entity_access` row access checks read and the `ChannelSharePermission`
-- row the sharing menu shows. Only a call's own channel is touched; a channel
-- the creator later shared the call to keeps the level they chose.
--
-- One row per call in each table, found through the call tables' keys and the
-- grants' unique indexes, so the update is small and index-driven.
--
-- Safe to re-run: it only lowers 'edit' rows on a call's own channel. A
-- backend instance still on the old code during the rollout can create a call
-- with a channel Edit grant after this ran, so once every instance runs the
-- new code, run this file again in one transaction:
--   psql "$DATABASE_URL" -1 -f <this file>
SET LOCAL lock_timeout = '5s';

UPDATE entity_access ea
SET access_level = 'comment', updated_at = NOW()
FROM (
    SELECT id, channel_id FROM calls WHERE channel_id IS NOT NULL
    UNION
    SELECT id, channel_id FROM call_records WHERE channel_id IS NOT NULL
) call
WHERE ea.entity_id = call.id
  AND ea.entity_type = 'call'
  AND ea.source_id = call.channel_id::text
  AND ea.source_type = 'channel'
  AND ea.access_level = 'edit';

UPDATE "ChannelSharePermission" csp
SET access_level = 'comment'
FROM (
    SELECT share_permission_id, channel_id FROM calls WHERE channel_id IS NOT NULL
    UNION
    SELECT share_permission_id, channel_id FROM call_records WHERE channel_id IS NOT NULL
) call
WHERE csp.share_permission_id = call.share_permission_id
  AND csp.channel_id = call.channel_id::text
  AND csp.access_level = 'edit';
