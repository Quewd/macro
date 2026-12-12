-- iCloud calendar work: at most one live lease per account, enforced by the
-- database, and a count of password refusals in a row kept apart from other
-- failures. calendar_icloud_work is new in this release and still empty, so
-- the index builds instantly; the column has a constant default (no rewrite).
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';

ALTER TABLE calendar_icloud_work
    ADD COLUMN auth_refusals integer NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX calendar_icloud_work_one_lease
    ON calendar_icloud_work (account_id)
    WHERE lease_id IS NOT NULL;
