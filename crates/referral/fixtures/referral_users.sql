-- Referrer: macro_user + User
INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
    ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 'referrer', 'referrer@test.example.com', 'cus_referrer');

INSERT INTO "User" (id, email, macro_user_id) VALUES
    ('macro|referrer@test.example.com', 'referrer@test.example.com', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid);

-- Referred: macro_user + User
INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
    ('cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid, 'referred', 'referred@test.example.com', 'cus_referred');

INSERT INTO "User" (id, email, macro_user_id) VALUES
    ('macro|referred@test.example.com', 'referred@test.example.com', 'cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid);
