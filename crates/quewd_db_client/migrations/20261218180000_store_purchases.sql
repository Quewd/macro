-- Purchases made inside the phone apps through Apple In-App Purchase and
-- Google Play Billing. The store stays the source of truth: every sync
-- overwrites the state from a verified store payload. Additive only.

-- One row per purchase lineage: a subscription (all its renewals share the
-- store_ref) or one consumable credit pack.
CREATE TABLE store_transaction (
    id UUID PRIMARY KEY,
    platform TEXT NOT NULL CHECK (platform IN ('apple', 'google')),
    -- Apple originalTransactionId, or Google purchaseToken.
    store_ref TEXT NOT NULL CHECK (length(store_ref) BETWEEN 1 AND 2048),
    user_id TEXT NOT NULL REFERENCES "User" (id) ON DELETE CASCADE,
    product_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('plan', 'credits')),
    -- The tier a plan grants, or the cents a pack grants.
    tier TEXT,
    credits_cents BIGINT CHECK (credits_cents IS NULL OR credits_cents > 0),
    status TEXT NOT NULL CHECK (
        status IN ('pending', 'active', 'grace', 'expired', 'revoked', 'refunded')
    ),
    environment TEXT NOT NULL CHECK (environment IN ('production', 'sandbox')),
    trial BOOLEAN NOT NULL DEFAULT FALSE,
    -- End of the paid (or trial) period; a cancelled plan keeps access until then.
    expires_at TIMESTAMPTZ,
    -- Time of the newest store event applied; older events never move the state.
    last_event_at TIMESTAMPTZ NOT NULL,
    credits_granted_at TIMESTAMPTZ,
    credits_reversed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (platform, store_ref)
);

CREATE INDEX store_transaction_user_id ON store_transaction (user_id, created_at DESC);

-- The expiry sweep reads only plans that still hold access.
CREATE INDEX store_transaction_expiring ON store_transaction (expires_at)
    WHERE kind = 'plan' AND status IN ('active', 'grace');

-- Every webhook / Pub/Sub message once: insert first, apply only if new.
CREATE TABLE store_notification (
    platform TEXT NOT NULL CHECK (platform IN ('apple', 'google')),
    notification_id TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outcome TEXT,
    PRIMARY KEY (platform, notification_id)
);
