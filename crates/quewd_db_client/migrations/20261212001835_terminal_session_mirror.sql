-- The list of agent sessions on a user's own computers (Claude Code, Codex,
-- Grok), copied up by the desktop app so every device shows it. Only the
-- listing is kept, never the transcript. The desktop replaces a user's rows
-- for one computer at a time; deleting the user removes them.
CREATE TABLE terminal_session_mirror (
    user_id TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    computer TEXT NOT NULL CHECK (length(computer) BETWEEN 1 AND 128),
    source TEXT NOT NULL CHECK (source IN ('claudeCode', 'codex', 'grok')),
    session_id TEXT NOT NULL CHECK (length(session_id) BETWEEN 1 AND 128),
    title TEXT NOT NULL CHECK (length(title) <= 512),
    project TEXT NOT NULL CHECK (length(project) <= 512),
    cwd TEXT NOT NULL CHECK (length(cwd) <= 1024),
    started_in TEXT NOT NULL CHECK (length(started_in) <= 32),
    last_activity_at TIMESTAMPTZ NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, computer, source, session_id)
);
