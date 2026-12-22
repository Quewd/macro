INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
    ('dddddddd-dddd-dddd-dddd-dddddddddddd'::uuid, 'consent', 'consent@test.com', 'cus_consent');

INSERT INTO "User" (id, email, macro_user_id) VALUES
    ('macro|consent@test.com', 'consent@test.com', 'dddddddd-dddd-dddd-dddd-dddddddddddd'::uuid);
