-- Two gaps that let mail reach memory teammates read.

SET LOCAL lock_timeout = '5s';

-- 1. document_email says a file came from mail only while its attachment
--    exists. Files people keep outlive their message and inbox, so where they
--    came from is kept here. No foreign key: copies name their source by id,
--    also after the source is gone. Files whose mail was gone before this
--    migration and that left the release queue cannot be told any more.
CREATE TABLE document_from_mail (
    document_id text PRIMARY KEY
);

CREATE FUNCTION remember_document_from_mail()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS
$$
    BEGIN
        INSERT INTO document_from_mail (document_id)
        SELECT DISTINCT linked.document_id
        FROM new_links linked
        ORDER BY linked.document_id
        ON CONFLICT DO NOTHING;
        RETURN NULL;
    END;
$$;

CREATE TRIGGER document_email_remember
    AFTER INSERT ON document_email
    REFERENCING NEW TABLE AS new_links
    FOR EACH STATEMENT
    EXECUTE FUNCTION remember_document_from_mail();

-- After the trigger, so a link added meanwhile is not missed.
INSERT INTO document_from_mail (document_id)
SELECT document_id FROM document_email
UNION
SELECT document_id FROM released_email_attachment_documents
ON CONFLICT DO NOTHING;

-- 2. The release before may_hold_mail still writes memory during a rollout or
--    after going back, and leaves the mark as it was. A change of text marks
--    the row again unless the writer declares, for its transaction, that its
--    research could not read mail.
CREATE FUNCTION mark_memory_may_hold_mail()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS
$$
    BEGIN
        NEW.may_hold_mail := TRUE;
        RETURN NEW;
    END;
$$;

CREATE TRIGGER memory_profile_mail BEFORE UPDATE ON memory_profile
    FOR EACH ROW WHEN (NEW.content IS DISTINCT FROM OLD.content AND NEW.content <> ''
        AND current_setting('quewd.memory_without_mail', true) IS DISTINCT FROM 'on')
    EXECUTE FUNCTION mark_memory_may_hold_mail();
CREATE TRIGGER memory_activity_mail BEFORE UPDATE ON memory_activity
    FOR EACH ROW WHEN (NEW.content IS DISTINCT FROM OLD.content AND NEW.content <> ''
        AND current_setting('quewd.memory_without_mail', true) IS DISTINCT FROM 'on')
    EXECUTE FUNCTION mark_memory_may_hold_mail();
CREATE TRIGGER memory_refresh_piece_mail BEFORE UPDATE ON memory_refresh_piece
    FOR EACH ROW WHEN (NEW.content IS DISTINCT FROM OLD.content AND NEW.content <> ''
        AND current_setting('quewd.memory_without_mail', true) IS DISTINCT FROM 'on')
    EXECUTE FUNCTION mark_memory_may_hold_mail();
