INSERT INTO
    public.macro_user (id, username, email, stripe_customer_id)
VALUES
    ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 'testuser', 'testuser@test.example.com', 'cus_test');

INSERT INTO
    public."User" (id, email, macro_user_id)
VALUES
    ('macro|user@user.example.com', 'testuser@test.example.com', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid);

INSERT INTO
    public.macro_user (id, username, email, stripe_customer_id)
VALUES
    ('99999999-9999-9999-9999-999999999999'::uuid, 'sharer', 'sharer@test.example.com', 'cus_sharer');

INSERT INTO
    public."User" (id, email, macro_user_id)
VALUES
    ('macro|sharer@user.example.com', 'sharer@test.example.com', '99999999-9999-9999-9999-999999999999'::uuid);

INSERT INTO
    public.github_links (id, macro_id, fusionauth_user_id, github_username, github_user_id) (
        SELECT
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid,
            'macro|user@user.example.com',
            'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid,
            'testuser',
            '12345'
    );

INSERT INTO
    public.in_progress_user_link (id, macro_user_id) (
        SELECT
            'cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid,
            'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid
    );
