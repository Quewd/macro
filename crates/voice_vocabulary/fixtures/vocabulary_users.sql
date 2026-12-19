INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES
    ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, 'vocabulary', 'vocabulary@test.com', 'cus_vocabulary');

INSERT INTO "User" (id, email, macro_user_id) VALUES
    ('macro|vocabulary@test.com', 'vocabulary@test.com', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid);
