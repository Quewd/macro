-- Makes one account the official Quewd account on Quips and pins the welcome post.
-- Run once, by hand, after the migration, with the account that speaks for Quewd:
--   psql "$DATABASE_URL" -v account="'macro|<email of that account>'" -f crates/quips/seed-official.sql
-- Safe to run again: the profile is kept, the post is only made once.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO quip_profile (id, user_id, handle, bio)
SELECT gen_random_uuid(), u.id, 'quewd', 'The team behind Quewd. News, tips and what is new.'
FROM "User" u WHERE u.id = :account
ON CONFLICT (user_id) DO UPDATE SET handle = 'quewd', bio = EXCLUDED.bio;

INSERT INTO quip_profile_ext (profile_id, display_name, official)
SELECT p.id, 'Quewd', true FROM quip_profile p WHERE p.user_id = :account
ON CONFLICT (profile_id) DO UPDATE SET display_name = 'Quewd', official = true;

-- The id is a UUIDv7 made from the clock so the post sorts with everything else.
WITH welcome AS (
  SELECT p.id AS author_id FROM quip_profile p WHERE p.user_id = :account
), fresh AS (
  INSERT INTO quip (id, author_id, body)
  SELECT (lpad(to_hex((extract(epoch FROM clock_timestamp()) * 1000)::bigint), 12, '0')
          || '7' || substr(md5(random()::text), 1, 3) || '8' || substr(md5(random()::text), 1, 15))::uuid,
         w.author_id,
         E'Welcome to Quips, the place for the Quewd community to keep in touch.\n\nPost what you are working on, share a picture or a short video, follow people, and use #hashtags and @mentions. Click anyone''s name to see their profile and send them a message.'
  FROM welcome w
  WHERE NOT EXISTS (SELECT 1 FROM quip_pinned)
  RETURNING id
)
INSERT INTO quip_pinned (quip_id) SELECT id FROM fresh;

COMMIT;
