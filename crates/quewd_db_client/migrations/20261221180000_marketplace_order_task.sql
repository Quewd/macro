-- Marketplace orders on tasks (legacy Quew workflow): an order paid without
-- a brief waits on the buyer's requirements, with no due date, and its clock
-- starts when they arrive; the seller can put the order on one of their tasks.
-- Additive: new columns are nullable and the widened status check accepts
-- everything the previous release writes. The previous release cannot read
-- 'awaiting_requirements'; before rolling back, run:
--   UPDATE marketplace_order SET status = 'in_progress',
--     due_at = now() + make_interval(days => delivery_days)
--   WHERE status = 'awaiting_requirements';

ALTER TABLE marketplace_order DROP CONSTRAINT marketplace_order_status_check;
ALTER TABLE marketplace_order ADD CONSTRAINT marketplace_order_status_check CHECK (
    status IN (
        'awaiting_payment', 'awaiting_requirements', 'in_progress', 'delivered',
        'in_revision', 'complete', 'canceled', 'refunded'
    )
) NOT VALID;
-- Existing rows only ever hold the old statuses; validate without the
-- write-blocking lock a plain ADD CONSTRAINT takes.
ALTER TABLE marketplace_order VALIDATE CONSTRAINT marketplace_order_status_check;

-- When the buyer sent the requirements (the clock started then).
ALTER TABLE marketplace_order ADD COLUMN requirements_submitted_at TIMESTAMPTZ;

-- The seller's task ("Document" id) that carries the order. A task carries
-- at most one order. No foreign key: a deleted task leaves the order intact.
ALTER TABLE marketplace_order ADD COLUMN task_id TEXT CHECK (char_length(task_id) <= 200);
CREATE UNIQUE INDEX marketplace_order_task ON marketplace_order (task_id)
    WHERE task_id IS NOT NULL;

-- Requirements reminders (legacy Quew rules). The seller's "Send reminder"
-- and the automatic brief reminders and alerts each go out once: a notice is
-- sent only after its row is inserted, and (order, key) is unique, so a
-- second press, a replayed request or two sweeps at once never send twice.
CREATE TABLE marketplace_order_notice (
    order_id UUID NOT NULL REFERENCES marketplace_order (id) ON DELETE CASCADE,
    key TEXT NOT NULL CHECK (char_length(key) <= 100),
    recipient_user_id TEXT REFERENCES "User" (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, key)
);

-- When the seller sent "Send reminder" (shown as "Reminder sent").
ALTER TABLE marketplace_order ADD COLUMN requirements_reminded_at TIMESTAMPTZ;
-- When the seller started without the requirements (legacy "Skip brief").
ALTER TABLE marketplace_order ADD COLUMN requirements_skipped_at TIMESTAMPTZ;

-- The reminder sweep reads only paid orders still waiting on requirements.
-- marketplace_order is small (orders started 2026-12), so a plain index build
-- holds its lock for milliseconds.
CREATE INDEX marketplace_order_awaiting_requirements ON marketplace_order (paid_at)
    WHERE status = 'awaiting_requirements';

-- A package without a revision count grants unlimited revisions, stored as
-- -1 (legacy UNLIMITED_QUEW_REVISIONS).
ALTER TABLE marketplace_order DROP CONSTRAINT marketplace_order_revisions_allowed_check;
ALTER TABLE marketplace_order
    ADD CONSTRAINT marketplace_order_revisions_allowed_check CHECK (revisions_allowed >= -1);

-- Automatic completion (legacy Quew review window): a delivery left alone
-- for the window (3 days by default) completes on its own. Set when the
-- site completed it, so both sides read "Completed automatically".
ALTER TABLE marketplace_order ADD COLUMN auto_completed_at TIMESTAMPTZ;
-- The review sweep reads only delivered orders, oldest delivery first.
CREATE INDEX marketplace_order_delivered ON marketplace_order (delivered_at)
    WHERE status = 'delivered';

-- Requests for more time (legacy rule O8): the seller asks for a later
-- delivery date; the buyer accepts or declines; no answer in 48 hours
-- accepts it. The pending request sits on the order (one at a time); every
-- request and how it ended is kept below for the order's activity.
ALTER TABLE marketplace_order ADD COLUMN extension_requested_at TIMESTAMPTZ;
ALTER TABLE marketplace_order ADD COLUMN extension_due_at TIMESTAMPTZ;
ALTER TABLE marketplace_order ADD COLUMN extension_reason TEXT
    CHECK (char_length(extension_reason) <= 300);
CREATE INDEX marketplace_order_extension_pending ON marketplace_order (extension_requested_at)
    WHERE extension_requested_at IS NOT NULL;
CREATE TABLE marketplace_order_extension (
    id UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES marketplace_order (id) ON DELETE CASCADE,
    previous_due_at TIMESTAMPTZ NOT NULL,
    proposed_due_at TIMESTAMPTZ NOT NULL,
    reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
    requested_at TIMESTAMPTZ NOT NULL,
    outcome TEXT CHECK (outcome IN ('accepted', 'declined', 'auto_accepted')),
    decided_at TIMESTAMPTZ
);
CREATE INDEX marketplace_order_extension_order ON marketplace_order_extension (order_id);
