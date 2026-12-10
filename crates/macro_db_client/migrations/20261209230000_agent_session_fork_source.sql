-- A session that continues a conversation another client holds (a Claude
-- Code or Codex session started in a terminal) forks it with ACP
-- `session/fork` and runs on the fork's new id, held in acp_session_id. The
-- conversation it forked is kept here, only to open the fork and to refuse a
-- second session continuing the same conversation; it is never loaded or
-- resumed. Nullable and without a default, so adding it rewrites nothing.
ALTER TABLE agent_session ADD COLUMN fork_from_acp_session_id TEXT;
