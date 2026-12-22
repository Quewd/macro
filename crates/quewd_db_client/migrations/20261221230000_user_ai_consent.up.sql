-- Which version of the "AI providers" notice each account agreed to, and when,
-- so a person is asked once per account rather than once per device. A missing
-- row means the account has not agreed.
CREATE TABLE user_ai_consent (
    user_id TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    version INT NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
