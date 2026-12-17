-- Quips: the community feed, and the one profile each account has.
-- New tables only, so no existing table is rewritten or locked for long.

CREATE TABLE quip_profile (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES "User" (id) ON UPDATE CASCADE ON DELETE CASCADE,
    handle TEXT NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,20}$'),
    bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE quip (
    id UUID PRIMARY KEY,
    author_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    parent_id UUID REFERENCES quip (id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 280),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX quip_feed_idx ON quip (id DESC) WHERE parent_id IS NULL AND deleted_at IS NULL;
CREATE INDEX quip_author_idx ON quip (author_id, id DESC);
CREATE INDEX quip_parent_idx ON quip (parent_id, id) WHERE parent_id IS NOT NULL;

CREATE TABLE quip_like (
    quip_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE,
    profile_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (quip_id, profile_id)
);
CREATE INDEX quip_like_profile_idx ON quip_like (profile_id);

CREATE TABLE quip_follow (
    follower_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    followed_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (follower_id, followed_id),
    CHECK (follower_id <> followed_id)
);
CREATE INDEX quip_follow_followed_idx ON quip_follow (followed_id);
