-- Personal plans paid through PayPal Subscriptions. One row per PayPal
-- subscription we create; PayPal stays the source of truth and each sync
-- overwrites status and period from it. Rows go with their account.
CREATE TABLE paypal_subscription (
    id TEXT PRIMARY KEY CHECK (id ~ '^I-[A-Z0-9]+$'),
    user_id TEXT NOT NULL REFERENCES "User" (id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL CHECK (plan_id ~ '^P-[A-Z0-9]+$'),
    status TEXT NOT NULL CHECK (
        status IN ('APPROVAL_PENDING', 'APPROVED', 'ACTIVE', 'SUSPENDED', 'CANCELLED', 'EXPIRED')
    ),
    -- End of the current (trial or paid) period; kept after a cancel.
    next_billing_time TIMESTAMPTZ,
    -- A cancelled subscription keeps its plan until this; cleared once revoked.
    access_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX paypal_subscription_user_id ON paypal_subscription (user_id, created_at DESC);

-- The end-of-access sweep reads only cancelled rows still holding access.
CREATE INDEX paypal_subscription_access_until ON paypal_subscription (access_until)
    WHERE status = 'CANCELLED' AND access_until IS NOT NULL;
