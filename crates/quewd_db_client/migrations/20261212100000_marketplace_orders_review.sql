-- Marketplace orders, review fixes. Additive and safe while the previous
-- release still runs: new columns are nullable, and the widened checks accept
-- everything the old code writes.

-- PayPal's approval page for an unpaid order, so the buyer can resume paying.
ALTER TABLE marketplace_order ADD COLUMN paypal_approve_url TEXT;
-- When PayPal refunded or reversed the payment.
ALTER TABLE marketplace_order ADD COLUMN refunded_at TIMESTAMPTZ;

-- 'refunded': PayPal returned the buyer's money. Final.
ALTER TABLE marketplace_order DROP CONSTRAINT marketplace_order_status_check;
ALTER TABLE marketplace_order ADD CONSTRAINT marketplace_order_status_check CHECK (
    status IN ('awaiting_payment', 'in_progress', 'delivered', 'in_revision', 'complete', 'canceled', 'refunded')
);

-- Notices the site itself wrote in an order's thread (imported from the old site).
ALTER TABLE marketplace_order_message DROP CONSTRAINT marketplace_order_message_author_role_check;
ALTER TABLE marketplace_order_message ADD CONSTRAINT marketplace_order_message_author_role_check CHECK (
    author_role IN ('buyer', 'seller', 'system')
);

-- A buyer account that goes takes its email with it, so a later account
-- that registers the same address never inherits the orders.
CREATE FUNCTION marketplace_order_detach_buyer() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.buyer_user_id IS NOT NULL AND NEW.buyer_user_id IS NULL THEN
        NEW.buyer_email := NULL;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER marketplace_order_detach_buyer
    BEFORE UPDATE OF buyer_user_id ON marketplace_order
    FOR EACH ROW EXECUTE FUNCTION marketplace_order_detach_buyer();
