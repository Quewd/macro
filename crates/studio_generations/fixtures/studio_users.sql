INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
    ('a7500000-0000-0000-0000-00000000000a'::uuid, 'studio-a', 'studio-a@test.com', 'cus_studio_a'),
    ('a7500000-0000-0000-0000-00000000000b'::uuid, 'studio-b', 'studio-b@test.com', 'cus_studio_b');

INSERT INTO "User" (id, email, macro_user_id) VALUES
    ('macro|studio-a@test.com', 'studio-a@test.com', 'a7500000-0000-0000-0000-00000000000a'::uuid),
    ('macro|studio-b@test.com', 'studio-b@test.com', 'a7500000-0000-0000-0000-00000000000b'::uuid);
