-- Quips, second step: pictures and video, reposts and quotes, @mentions, #hashtags,
-- notifications, an official account with a pinned post, report/mute/block.
-- New tables only: nothing existing is altered, rewritten or locked.

-- Per-profile extras: a display name and picture of their own, and the official mark.
CREATE TABLE quip_profile_ext (
    profile_id UUID PRIMARY KEY REFERENCES quip_profile (id) ON DELETE CASCADE,
    display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 50),
    avatar_file_id TEXT CHECK (avatar_file_id IS NULL OR avatar_file_id ~ '^[A-Za-z0-9_-]{8,80}$'),
    official BOOLEAN NOT NULL DEFAULT false
);

-- Up to four pictures or one video on a quip. The files live in the static file service.
CREATE TABLE quip_media (
    id UUID PRIMARY KEY,
    quip_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE,
    position SMALLINT NOT NULL DEFAULT 0,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    file_id TEXT NOT NULL CHECK (file_id ~ '^[A-Za-z0-9_-]{8,80}$')
);
CREATE INDEX quip_media_quip_idx ON quip_media (quip_id, position);

-- A repost shows someone else's quip in the reposter's feed. The id is a UUIDv7, so
-- the feed can sort reposts and quips together.
CREATE TABLE quip_repost (
    id UUID PRIMARY KEY,
    quip_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE,
    profile_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (quip_id, profile_id)
);
CREATE INDEX quip_repost_profile_idx ON quip_repost (profile_id, id DESC);

-- A quote is a quip of its own that carries another quip.
CREATE TABLE quip_quote (
    quip_id UUID PRIMARY KEY REFERENCES quip (id) ON DELETE CASCADE,
    quoted_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE
);
CREATE INDEX quip_quote_quoted_idx ON quip_quote (quoted_id);

CREATE TABLE quip_hashtag (
    quip_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE,
    tag TEXT NOT NULL CHECK (tag ~ '^[a-z0-9_]{1,40}$'),
    PRIMARY KEY (quip_id, tag)
);
CREATE INDEX quip_hashtag_tag_idx ON quip_hashtag (tag, quip_id DESC);

CREATE TABLE quip_mention (
    quip_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE,
    profile_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    PRIMARY KEY (quip_id, profile_id)
);

CREATE TABLE quip_notification (
    id UUID PRIMARY KEY,
    recipient_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    actor_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('mention', 'reply', 'like', 'repost', 'quote', 'follow')),
    quip_id UUID REFERENCES quip (id) ON DELETE CASCADE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX quip_notification_recipient_idx ON quip_notification (recipient_id, id DESC);
CREATE INDEX quip_notification_unread_idx ON quip_notification (recipient_id) WHERE read_at IS NULL;

CREATE TABLE quip_report (
    quip_id UUID NOT NULL REFERENCES quip (id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (quip_id, reporter_id)
);

-- Muted people vanish from your feed; blocked people also cannot follow, reply to or
-- mention you, and neither of you sees the other's quips.
CREATE TABLE quip_mute (
    profile_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    muted_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    PRIMARY KEY (profile_id, muted_id),
    CHECK (profile_id <> muted_id)
);
CREATE TABLE quip_block (
    profile_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES quip_profile (id) ON DELETE CASCADE,
    PRIMARY KEY (profile_id, blocked_id),
    CHECK (profile_id <> blocked_id)
);
CREATE INDEX quip_block_blocked_idx ON quip_block (blocked_id);

-- The quip pinned to the top of the feed (the official welcome post).
CREATE TABLE quip_pinned (
    quip_id UUID PRIMARY KEY REFERENCES quip (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
