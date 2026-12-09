-- PayPal is told the payer's macro_user id, never the email. A team
-- subscription stays marked as one after its team is deleted (team_id goes
-- NULL), so it is cancelled instead of granting a personal plan.
ALTER TABLE paypal_subscription
    ADD COLUMN payer UUID REFERENCES macro_user (id) ON DELETE CASCADE,
    ADD COLUMN for_team BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0);

UPDATE paypal_subscription p
SET payer = u.macro_user_id, for_team = p.team_id IS NOT NULL
FROM "User" u
WHERE u.id = p.user_id;

ALTER TABLE paypal_subscription ALTER COLUMN payer SET NOT NULL;

CREATE INDEX paypal_subscription_team_id ON paypal_subscription (team_id, created_at DESC)
    WHERE team_id IS NOT NULL;

-- Team subscriptions still charging after their team was deleted.
CREATE INDEX paypal_subscription_orphaned ON paypal_subscription (id)
    WHERE for_team AND team_id IS NULL AND status IN ('ACTIVE', 'SUSPENDED');
