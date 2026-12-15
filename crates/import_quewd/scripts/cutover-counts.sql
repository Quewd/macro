-- Read-only row counts: every table the two loaders write to, the ledger by source, and the notification/email
-- tables (these must not change). Output is table,count only. Run before and after, then diff.
BEGIN READ ONLY;
SELECT 'T '||t, n FROM (
 SELECT 'comms_channels' t,(SELECT count(*) FROM comms_channels) n UNION ALL
 SELECT 'comms_channel_participants',(SELECT count(*) FROM comms_channel_participants) UNION ALL
 SELECT 'comms_messages',(SELECT count(*) FROM comms_messages) UNION ALL
 SELECT 'comms_message_threads',(SELECT count(*) FROM comms_message_threads) UNION ALL
 SELECT 'comms_reactions',(SELECT count(*) FROM comms_reactions) UNION ALL
 SELECT 'comms_activity',(SELECT count(*) FROM comms_activity) UNION ALL
 SELECT 'call_entities',(SELECT count(*) FROM call_entities) UNION ALL
 SELECT 'call_entity_sources',(SELECT count(*) FROM call_entity_sources) UNION ALL
 SELECT 'call_entity_transcripts',(SELECT count(*) FROM call_entity_transcripts) UNION ALL
 SELECT 'call_entity_transcript_segments',(SELECT count(*) FROM call_entity_transcript_segments) UNION ALL
 SELECT 'entity_access',(SELECT count(*) FROM entity_access) UNION ALL
 SELECT 'SharePermission',(SELECT count(*) FROM "SharePermission") UNION ALL
 SELECT 'foreign_entity',(SELECT count(*) FROM foreign_entity)) x
UNION ALL SELECT 'L '||foreign_entity_source||' '||split_part(foreign_entity_id,':',1), count(*) FROM foreign_entity
  WHERE foreign_entity_source IN ('quewd-chat','quewd-recording') GROUP BY 1
UNION ALL SELECT 'N notification',(SELECT count(*) FROM notification)
UNION ALL SELECT 'N user_notification',(SELECT count(*) FROM user_notification)
UNION ALL SELECT 'N notification_email_sent',(SELECT count(*) FROM notification_email_sent)
UNION ALL SELECT 'N channel_notification_email_sent',(SELECT count(*) FROM channel_notification_email_sent)
UNION ALL SELECT 'N notification_message_receipt',(SELECT count(*) FROM notification_message_receipt)
ORDER BY 1;
ROLLBACK;
