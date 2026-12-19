-- Additive: one new table, nothing existing is touched.
-- The foreign key briefly locks its referenced table; fail fast rather than
-- queue writers behind a long transaction.
SET LOCAL lock_timeout = '3s';

-- A user's conversation sidebar sections and where each thread sits, as one
-- small JSON document so the arrangement follows them across devices. The
-- service validates its shape and size; `version` lets a device overwrite
-- only what it last read.
CREATE TABLE user_conversation_sections (
    user_id TEXT PRIMARY KEY REFERENCES "User" (id) ON DELETE CASCADE,
    document JSONB NOT NULL,
    version BIGINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
