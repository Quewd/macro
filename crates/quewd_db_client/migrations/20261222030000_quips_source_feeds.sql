-- Quips source feeds: profiles that carry the public posts of a well-known
-- account from another site (YouTube, Bluesky, a blog, a news site, later X),
-- clearly labelled and linked to the original. A source feed has no account:
-- nobody can sign in as it or message it, and it never writes replies.
--
-- Only quick changes to existing tables: a nullable column default (no rewrite)
-- and a constraint added NOT VALID then validated (no long lock).

SET LOCAL lock_timeout = '5s';

-- A source feed's profile has no account.
ALTER TABLE quip_profile ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE quip_profile ADD COLUMN kind TEXT NOT NULL DEFAULT 'person';
ALTER TABLE quip_profile ADD CONSTRAINT quip_profile_kind_account
    CHECK ((kind = 'person' AND user_id IS NOT NULL)
        OR (kind = 'source' AND user_id IS NULL AND handle LIKE 'feed\_%')) NOT VALID;
ALTER TABLE quip_profile VALIDATE CONSTRAINT quip_profile_kind_account;

-- What a source feed carries and where it comes from.
CREATE TABLE quip_source (
    profile_id UUID PRIMARY KEY REFERENCES quip_profile (id) ON DELETE CASCADE,
    -- The person or outlet, as they call themselves.
    person_name TEXT NOT NULL CHECK (char_length(person_name) BETWEEN 1 AND 60),
    -- Where the posts come from.
    platform TEXT NOT NULL CHECK (platform IN ('x', 'youtube', 'bluesky', 'rss')),
    topic TEXT NOT NULL CHECK (topic IN ('tech_ai', 'news', 'creators', 'music', 'politics')),
    -- The official account or site, shown on the profile.
    home_url TEXT NOT NULL CHECK (home_url ~ '^https://'),
    -- What the fetcher reads: a feed address, or the account id on the platform.
    feed_ref TEXT NOT NULL,
    -- Off: nothing is fetched and its posts leave every list.
    enabled BOOLEAN NOT NULL DEFAULT true,
    next_fetch_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_fetched_at TIMESTAMPTZ,
    fail_count INT NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (platform, feed_ref)
);
CREATE INDEX quip_source_due_idx ON quip_source (next_fetch_at) WHERE enabled;

-- One quip per original post: the original's id is unique per source, so a
-- post is never brought in twice. The original's counts are kept apart from
-- Quewd's own likes and replies.
CREATE TABLE quip_source_item (
    quip_id UUID PRIMARY KEY REFERENCES quip (id) ON DELETE CASCADE,
    source_id UUID NOT NULL REFERENCES quip_source (profile_id) ON DELETE CASCADE,
    external_id TEXT NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 300),
    original_url TEXT NOT NULL CHECK (original_url ~ '^https://'),
    title TEXT,
    preview_image_url TEXT CHECK (preview_image_url IS NULL OR preview_image_url ~ '^https://'),
    published_at TIMESTAMPTZ NOT NULL,
    -- The original site's numbers, when it gives them.
    origin_likes BIGINT,
    origin_replies BIGINT,
    origin_views BIGINT,
    -- When the original was last seen to still exist.
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source_id, external_id)
);
CREATE INDEX quip_source_item_check_idx ON quip_source_item (checked_at);

-- The "Feeds" list: topics a person turned off (or on, for those off by default).
CREATE TABLE quip_source_topic_pref (
    profile_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    topic TEXT NOT NULL CHECK (topic IN ('tech_ai', 'news', 'creators', 'music', 'politics')),
    enabled BOOLEAN NOT NULL,
    PRIMARY KEY (profile_id, topic)
);

-- Set once a person was given the starter follows, so an unfollow is never undone.
CREATE TABLE quip_source_onboarded (
    profile_id UUID PRIMARY KEY REFERENCES quip_profile (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A request from the real person (or their team) to claim or remove a feed.
CREATE TABLE quip_source_request (
    id UUID PRIMARY KEY,
    source_id UUID NOT NULL REFERENCES quip_source (profile_id) ON DELETE CASCADE,
    requester_id UUID REFERENCES quip_profile (id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('claim', 'remove')),
    contact TEXT NOT NULL CHECK (char_length(contact) BETWEEN 3 AND 200),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX quip_source_request_created_idx ON quip_source_request (created_at DESC);
