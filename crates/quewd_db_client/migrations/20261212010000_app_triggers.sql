-- Routines' `app` trigger.
--
-- Polling: what each look at an owner's app saw, so the next look admits
-- only what is new or changed. A row in app_poll_looks means the app was
-- looked at once already: its first look only remembers.
CREATE TABLE IF NOT EXISTS app_poll_looks (
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    looked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
-- connectors' credential key.
CREATE TABLE IF NOT EXISTS app_webhook_endpoints (
    id UUID PRIMARY KEY,
    owner TEXT NOT NULL,
    app TEXT NOT NULL,
    vendor_endpoint_id TEXT NOT NULL,
    secret BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner, app)
);

-- Deliveries already admitted, by the vendor's id: a retry adds no run.
CREATE TABLE IF NOT EXISTS app_webhook_deliveries (
    endpoint_id UUID NOT NULL REFERENCES app_webhook_endpoints (id) ON DELETE CASCADE,
    delivery_id TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (endpoint_id, delivery_id)
);
