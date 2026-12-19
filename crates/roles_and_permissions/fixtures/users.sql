INSERT INTO "macro_user" (id, username, email, stripe_customer_id)
VALUES
    ('a1111111-1111-1111-1111-111111111111', 'user@user.example.com', 'user@user.example.com', 'cus_1234'),
    ('a2222222-2222-2222-2222-222222222222', 'user2@user.example.com', 'user2@user.example.com', 'cus_12345');

INSERT INTO "User" ("id", "email", "name", "stripeCustomerId", "macro_user_id") VALUES
('macro|user@user.example.com', 'user@user.example.com', 'User', 'cus_1234', 'a1111111-1111-1111-1111-111111111111'),
('macro|user2@user.example.com', 'user2@user.example.com', 'User2', 'cus_12345', 'a2222222-2222-2222-2222-222222222222');

INSERT INTO "RolesOnUsers" ("userId", "roleId") VALUES
('macro|user@user.example.com', 'professional_subscriber'),
('macro|user@user.example.com', 'corporate'),
('macro|user2@user.example.com', 'corporate');
