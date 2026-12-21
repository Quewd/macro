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
