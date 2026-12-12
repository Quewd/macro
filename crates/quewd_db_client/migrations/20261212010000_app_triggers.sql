-- Routines' `app` trigger.
--
-- Polling: what each look at an owner's app saw, so the next look admits
-- only what is new or changed. looked_at is set once the app was looked at:
-- its first look only remembers. claimed_at is the replica lease: one
-- replica looks at an app per round.
CREATE TABLE IF NOT EXISTS app_poll_looks (
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    looked_at TIMESTAMPTZ,
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner, app)
);

CREATE TABLE IF NOT EXISTS app_poll_items (
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    item_id TEXT NOT NULL,
    updated_at TEXT,
    seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner, app, item_id),
    FOREIGN KEY (owner, app) REFERENCES app_poll_looks (owner, app) ON DELETE CASCADE
);

-- The routine event id each polled change was given, so a look that fails
-- after admitting some changes admits them again under the same ids, which
-- admission takes once. Forgotten after 30 days.
CREATE TABLE IF NOT EXISTS app_poll_events (
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    item_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    -- The item's update time as the app wrote it; '' when it gives none.
    version TEXT NOT NULL,
    event_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner, app, item_id, kind, version)
);

CREATE INDEX IF NOT EXISTS app_poll_events_created_at ON app_poll_events (created_at);

-- Push: webhook endpoints registered with a vendor through one owner's
-- connection. The signing secret is AES-256-GCM encrypted with the
-- connectors' credential key, bound to the row's id; empty while the vendor
-- is being asked, or when its tool returned none. The row is written before
-- the vendor is asked, so an endpoint is never registered twice.
CREATE TABLE IF NOT EXISTS app_webhook_endpoints (
    id UUID PRIMARY KEY,
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    vendor_endpoint_id TEXT,
    secret BYTEA NOT NULL DEFAULT ''::BYTEA,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner, app)
);

-- Verified deliveries, by the vendor's id so a retry adds nothing. Routine
-- admission takes them from here (admitted_at set once it has); one it
-- cannot take waits next_attempt_at, backing off. Kept 30 days.
CREATE TABLE IF NOT EXISTS app_webhook_deliveries (
    endpoint_id UUID NOT NULL REFERENCES app_webhook_endpoints (id) ON DELETE CASCADE,
    delivery_id TEXT NOT NULL,
    -- The routine event it becomes: fixed here, so admitting it again after
    -- a failure, or from another replica, adds no second run.
    event_id UUID NOT NULL,
    kind TEXT NOT NULL,
    item_id TEXT NOT NULL,
    title TEXT,
    updated_at TEXT,
    payload JSONB,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    admitted_at TIMESTAMPTZ,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (endpoint_id, delivery_id)
);

CREATE INDEX IF NOT EXISTS app_webhook_deliveries_pending
    ON app_webhook_deliveries (next_attempt_at)
    WHERE admitted_at IS NULL;

CREATE INDEX IF NOT EXISTS app_webhook_deliveries_received_at
    ON app_webhook_deliveries (received_at);
