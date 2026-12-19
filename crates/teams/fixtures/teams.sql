INSERT INTO "macro_user" (id, username, email, stripe_customer_id)
VALUES
    ('a1111111-1111-1111-1111-111111111111', 'user@user.example.com', 'user@user.example.com', 'cus_1234'),
    ('a2222222-2222-2222-2222-222222222222', 'user2@user.example.com', 'user2@user.example.com', 'stripe_user2'),
    ('a3333333-3333-3333-3333-333333333333', 'user3@user.example.com', 'user3@user.example.com', 'stripe_user3'),
    ('a4444444-4444-4444-4444-444444444444', 'user4@user.example.com', 'user4@user.example.com', 'stripe_user4');

INSERT INTO "User" ("id", "email", "name", "stripeCustomerId", "macro_user_id") VALUES
('macro|user@user.example.com', 'user@user.example.com', 'User', 'cus_1234', 'a1111111-1111-1111-1111-111111111111'),
('macro|user2@user.example.com', 'user2@user.example.com', 'User2', NULL, 'a2222222-2222-2222-2222-222222222222'),
('macro|user3@user.example.com', 'user3@user.example.com', 'User3', NULL, 'a3333333-3333-3333-3333-333333333333'),
('macro|user4@user.example.com', 'user4@user.example.com', 'User4', NULL, 'a4444444-4444-4444-4444-444444444444');

INSERT INTO team(id, name, owner_id, subscription_id, seat_count)
VALUES ('11111111-1111-1111-1111-111111111111', 'team1', 'macro|user@user.example.com', 'sub_1', 3), -- seat count is 3 for 2 invites and 1 member
       ('22222222-2222-2222-2222-222222222222', 'team2', 'macro|user4@user.example.com', NULL, 1);

INSERT INTO team_invite (id, team_id, email, team_role, invited_by, created_at, last_sent_at)
VALUES ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'invite@quewd.com', 'member', 'macro|user@user.example.com', NOW(), NOW()),
       ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'user3@user.example.com', 'member', 'macro|user@user.example.com', NOW(), NOW());

INSERT INTO team_user (team_id, user_id, team_role)
VALUES ('11111111-1111-1111-1111-111111111111', 'macro|user@user.example.com', 'owner'),
       ('11111111-1111-1111-1111-111111111111', 'macro|user2@user.example.com', 'member'),
       ('22222222-2222-2222-2222-222222222222', 'macro|user4@user.example.com', 'owner');
