-- Quewd now names the Content-ID it gives an attached file
-- `<file-id>@attachments.quewd.com` (before: `@attachments.macro.com`). Mail
-- sent before keeps the old host, so a provider copy matches a draft's file
-- when its Content-ID is the file's own, or, when the file has none, either
-- generated form.
CREATE FUNCTION email_attachment_cid_matches(provider_cid TEXT, own_cid TEXT, file_id UUID)
RETURNS BOOLEAN AS $$
SELECT CASE
    WHEN own_cid IS NOT NULL THEN trim(both '<>' from provider_cid) = trim(both '<>' from own_cid)
    ELSE trim(both '<>' from provider_cid) IN (
        file_id::text || '@attachments.quewd.com',
        file_id::text || '@attachments.macro.com')
END
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION email_draft_provider_attachment_ids(UUID, UUID)
RETURNS TABLE(attachment_id UUID) AS $$
SELECT a.id FROM email_attachments a
        JOIN email_messages m ON m.id=a.message_id WHERE m.id=$1 AND m.link_id=$2
        AND NOT EXISTS(SELECT 1 FROM email_draft_attachment_removals r WHERE r.message_id=m.id AND (r.provider_id=a.provider_attachment_id OR trim(both '<>' from r.content_id)=trim(both '<>' from a.content_id)))
        AND NOT EXISTS(SELECT 1 FROM email_attachments_drafts u WHERE u.draft_id=m.id AND email_attachment_cid_matches(a.content_id,u.content_id,u.id))
        AND NOT EXISTS(SELECT 1 FROM email_attachments_fwd f JOIN email_attachments original ON original.id=f.attachment_id WHERE f.message_id=m.id AND (trim(both '<>' from a.content_id)=trim(both '<>' from original.content_id) OR email_attachment_cid_matches(a.content_id,NULL,f.attachment_id)))
        UNION SELECT f.attachment_id FROM email_attachments_fwd f JOIN email_messages m ON m.id=f.message_id WHERE m.id=$1 AND m.link_id=$2
$$ LANGUAGE sql STABLE;
