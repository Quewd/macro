INSERT INTO macro_user (id, email, stripe_customer_id, username)
VALUES ('11111111-1111-1111-1111-111111111111', 'test@quewd.com', 'cus_123', 'u1'),
       ('22222222-2222-2222-2222-222222222222', 'test2@quewd.com', 'cus_124', 'u2');

INSERT INTO macro_user_email_verification (macro_user_id, email, is_verified)
VALUES ('11111111-1111-1111-1111-111111111111', 'test@quewd.com', true),
       ('22222222-2222-2222-2222-222222222222', 'test2@quewd.com', true);


INSERT INTO "User" ("id", "email", "macro_user_id")
VALUES ('macro|test@quewd.com', 'test@quewd.com', '11111111-1111-1111-1111-111111111111'),
       ('macro|test2@quewd.com', 'test2@quewd.com', '22222222-2222-2222-2222-222222222222');
