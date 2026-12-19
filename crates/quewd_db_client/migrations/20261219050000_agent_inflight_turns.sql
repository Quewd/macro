-- Running turns of prompts that are not conversation-journal turns (channel
-- mentions), so a lost replica's turn can be resumed or its reply settled.
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS agent_inflight_turns (
    action_id uuid PRIMARY KEY,
    session_id uuid NOT NULL,
    entry jsonb NOT NULL,
    in_flight jsonb NOT NULL,
    resume_attempts smallint NOT NULL DEFAULT 0,
    dispatched boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_inflight_turns_session_idx ON agent_inflight_turns (session_id);
