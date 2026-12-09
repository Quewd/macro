-- A subscription cancelled as a second charge or a second trial: any
-- payment PayPal takes for it is refunded.
ALTER TABLE paypal_subscription
    ADD COLUMN duplicate BOOLEAN NOT NULL DEFAULT false;
