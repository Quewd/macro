-- Each user's one ongoing thread with Q, the built-in assistant: the agent
-- session every device reopens instead of starting a new one. A missing row
-- means the user has not opened Q yet; deleting the session or the user
-- removes the row, so the next open starts a new thread.
CREATE TABLE user_q_thread (
    user_id TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES agent_session("id") ON DELETE CASCADE,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX user_q_thread_session_id_idx ON user_q_thread (session_id);
