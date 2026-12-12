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

-- Push: webhook endpoints registered with a vendor through one owner's
-- connection. The signing secret is AES-256-GCM encrypted with the
-- connectors' credential key; empty when the vendor's tool returned none
-- (the endpoint exists, so it is never registered again).
CREATE TABLE IF NOT EXISTS app_webhook_endpoints (
    id UUID PRIMARY KEY,
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    vendor_endpoint_id TEXT NOT NULL,
    secret BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner, app)
);

-- Verified deliveries, by the vendor's id so a retry adds nothing. Routine
-- admission takes them from here (admitted_at set once it has).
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
    PRIMARY KEY (endpoint_id, delivery_id)
);

CREATE INDEX IF NOT EXISTS app_webhook_deliveries_pending
    ON app_webhook_deliveries (received_at)
    WHERE admitted_at IS NULL;
