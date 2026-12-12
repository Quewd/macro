-- Marketplace orders: a buyer pays once (PayPal Orders) for one package of a
-- listing; the seller delivers, the buyer accepts or asks for a revision.
-- PayPal stays the source of truth for payment; an order leaves
-- awaiting_payment only through a verified capture (or the one-time import
-- of orders the old site already took payment for, legacy_id set).

-- Listings offered for sale and their packages (price, delivery, revisions,
-- word pricing). The server prices every order from here. A listing goes with
-- its seller's account; its orders keep their own copy of what was bought.
CREATE TABLE marketplace_listing (
    store_slug TEXT NOT NULL CHECK (store_slug ~ '^[a-z0-9-]{1,100}$'),
    listing_slug TEXT NOT NULL CHECK (listing_slug ~ '^[a-z0-9-]{1,200}$'),
    title TEXT NOT NULL,
    seller_user_id TEXT NOT NULL REFERENCES "User" (id) ON DELETE CASCADE,
    seller_name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    packages JSONB NOT NULL CHECK (jsonb_typeof(packages) = 'array'),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (store_slug, listing_slug)
);

-- One order. Buyer and seller rows may go (account deleted); the order stays
-- for the other party with the names it was made under. An imported order
-- whose buyer has no V2 account yet carries the buyer's email instead.
CREATE TABLE marketplace_order (
    id UUID PRIMARY KEY,
    store_slug TEXT NOT NULL,
    listing_slug TEXT NOT NULL,
    title TEXT NOT NULL,
    package_key TEXT NOT NULL,
    package_title TEXT NOT NULL,
    words INT CHECK (words >= 0),
    amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
    currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    buyer_user_id TEXT REFERENCES "User" (id) ON DELETE SET NULL,
    buyer_email TEXT,
    buyer_name TEXT NOT NULL,
    seller_user_id TEXT REFERENCES "User" (id) ON DELETE SET NULL,
    seller_name TEXT NOT NULL,
    brief TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (
        status IN ('awaiting_payment', 'in_progress', 'delivered', 'in_revision', 'complete', 'canceled')
    ),
    delivery_days INT NOT NULL DEFAULT 0,
    revisions_allowed INT NOT NULL DEFAULT 0 CHECK (revisions_allowed >= 0),
    revisions_used INT NOT NULL DEFAULT 0 CHECK (revisions_used >= 0),
    paypal_order_id TEXT UNIQUE,
    paypal_capture_id TEXT UNIQUE,
    due_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    -- The old site's order id for imported orders: a rerun of the import
    -- updates the same row.
    legacy_id TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (status = 'awaiting_payment' OR status = 'canceled' OR paypal_capture_id IS NOT NULL OR legacy_id IS NOT NULL)
);

CREATE INDEX marketplace_order_buyer ON marketplace_order (buyer_user_id, created_at DESC);
CREATE INDEX marketplace_order_seller ON marketplace_order (seller_user_id, created_at DESC);
CREATE INDEX marketplace_order_buyer_email ON marketplace_order (lower(buyer_email), created_at DESC)
    WHERE buyer_user_id IS NULL;

-- The order's thread. Rows go with their order.
CREATE TABLE marketplace_order_message (
    id UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES marketplace_order (id) ON DELETE CASCADE,
    author_user_id TEXT REFERENCES "User" (id) ON DELETE SET NULL,
    author_role TEXT NOT NULL CHECK (author_role IN ('buyer', 'seller')),
    author_name TEXT NOT NULL,
    body TEXT NOT NULL,
    legacy_id TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX marketplace_order_message_order ON marketplace_order_message (order_id, created_at);

CREATE TABLE marketplace_order_delivery (
    id UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES marketplace_order (id) ON DELETE CASCADE,
    sequence INT NOT NULL CHECK (sequence > 0),
    message TEXT NOT NULL DEFAULT '',
    -- [{kind: document|quewd_file, refId, name, linked}]: V2 documents, or
    -- old-site files opened through their V2 Assets link.
    files JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(files) = 'array'),
    created_by_user_id TEXT REFERENCES "User" (id) ON DELETE SET NULL,
    legacy_id TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (order_id, sequence)
);

CREATE TABLE marketplace_order_revision (
    id UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES marketplace_order (id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    requested_by_user_id TEXT REFERENCES "User" (id) ON DELETE SET NULL,
    legacy_id TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX marketplace_order_revision_order ON marketplace_order_revision (order_id, created_at);
