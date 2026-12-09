-- A team owner's PayPal subscription pays for the team's seats. A deleted
-- team leaves the row (it still names the payer); its effects stop.
ALTER TABLE paypal_subscription
    ADD COLUMN team_id UUID REFERENCES "team"(id) ON DELETE SET NULL;
