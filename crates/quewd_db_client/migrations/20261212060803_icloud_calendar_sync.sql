SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';

-- iCloud calendars, read over CalDAV with an iCloud Mail link's app-specific
-- password. The checks are replaced NOT VALID; the next migration validates
-- them outside this transaction's schema-changing locks.
ALTER TABLE calendar_accounts DROP CONSTRAINT calendar_accounts_provider_check;
ALTER TABLE calendar_accounts ADD CONSTRAINT calendar_accounts_provider_check
    CHECK(provider IN ('google','outlook','icloud')) NOT VALID;
ALTER TABLE calendar_event_sources DROP CONSTRAINT calendar_event_sources_source_kind_check;
ALTER TABLE calendar_event_sources ADD CONSTRAINT calendar_event_sources_source_kind_check
    CHECK(source_kind IN ('google','outlook','icloud')) NOT VALID;
ALTER TABLE calendar_events DROP CONSTRAINT calendar_events_canonical_source_kind_check;
ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_canonical_source_kind_check
    CHECK(canonical_source_kind IN ('google','outlook','icloud')) NOT VALID;

-- One discovery row per account (calendar_id NULL) and one sync row per
-- calendar. A row is fenced by the link generations it was made under.
CREATE TABLE calendar_icloud_work (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES calendar_accounts(id) ON DELETE CASCADE,
    calendar_id uuid REFERENCES calendars(id) ON DELETE CASCADE,
    sync_generation bigint NOT NULL,
    grant_generation bigint NOT NULL,
    -- The RFC 6578 token of the last finished round; NULL lists everything.
    sync_token text,
    -- A listed round in progress: its next token, the resources still to
    -- import, and, for a full listing, every resource it listed.
    listed boolean NOT NULL DEFAULT false,
    next_token text,
    pending_urls text[] NOT NULL DEFAULT '{}',
    full_scan boolean NOT NULL DEFAULT true,
    scan_urls text[] NOT NULL DEFAULT '{}',
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    next_run_at timestamptz NOT NULL DEFAULT now(),
    lease_id uuid,
    lease_until timestamptz,
    last_error text,
    attempts integer NOT NULL DEFAULT 0,
    CHECK(ends_at > starts_at)
);
CREATE UNIQUE INDEX calendar_icloud_work_account_unique
    ON calendar_icloud_work(account_id) WHERE calendar_id IS NULL;
CREATE UNIQUE INDEX calendar_icloud_work_calendar_unique
    ON calendar_icloud_work(account_id, calendar_id) WHERE calendar_id IS NOT NULL;
CREATE INDEX calendar_icloud_work_due ON calendar_icloud_work(next_run_at);

-- An iCloud event's changes reach its viewers through the projection relay,
-- as an Outlook event's do.
CREATE OR REPLACE FUNCTION calendar_outlook_projection_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    row_value calendar_events;
    out_of_office boolean;
BEGIN
    IF TG_OP='DELETE' THEN row_value:=OLD; ELSE row_value:=NEW; END IF;
    IF row_value.canonical_source_kind IN ('outlook','icloud') THEN
        out_of_office:=CASE TG_OP
            WHEN 'INSERT' THEN NEW.event_type='out_of_office'
            WHEN 'DELETE' THEN OLD.event_type='out_of_office'
            ELSE OLD.event_type='out_of_office' OR NEW.event_type='out_of_office'
        END;
        -- A revision still waiting keeps the hint of every change it carries.
        INSERT INTO calendar_projection_outbox(event_id,owner_id,link_id,change_kind,team_ooo_changed)
        VALUES(row_value.id,row_value.owner_id,row_value.source_link_id,lower(CASE WHEN TG_OP='INSERT' THEN 'created' WHEN TG_OP='UPDATE' THEN 'updated' ELSE 'deleted' END),out_of_office)
        ON CONFLICT(event_id) DO UPDATE SET change_kind=CASE WHEN calendar_projection_outbox.change_kind='created' AND EXCLUDED.change_kind='updated' THEN 'created' ELSE EXCLUDED.change_kind END,owner_id=EXCLUDED.owner_id,link_id=EXCLUDED.link_id,revision=calendar_projection_outbox.revision+1,next_run_at=now(),
            team_ooo_changed=calendar_projection_outbox.team_ooo_changed OR EXCLUDED.team_ooo_changed;
    END IF;
    RETURN NULL;
END $$;
