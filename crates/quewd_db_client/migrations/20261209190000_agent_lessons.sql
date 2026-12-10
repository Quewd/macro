-- What an agent tried, what went wrong and what to do instead, per user.
-- The Quewd agent and the paired Claude Code and Codex helpers share it.
-- The same mistake in the same scope is one row (fingerprint), never two.
CREATE TABLE agent_lesson (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    tried TEXT NOT NULL,
    went_wrong TEXT NOT NULL,
    do_instead TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL CHECK (source IN ('tool_failure', 'user_correction', 'user_rejection', 'agent_note')),
    agent TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
    promoted BOOLEAN NOT NULL DEFAULT FALSE,
    confirmations INT NOT NULL DEFAULT 0,
    contradictions INT NOT NULL DEFAULT 0,
    occurrences INT NOT NULL DEFAULT 1,
    times_loaded INT NOT NULL DEFAULT 0,
    fingerprint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_loaded_at TIMESTAMPTZ,
    UNIQUE (user_id, fingerprint)
);

CREATE INDEX agent_lesson_user_status_idx ON agent_lesson (user_id, status, updated_at DESC);
