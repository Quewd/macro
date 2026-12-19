-- How many times recovery has resumed this turn by itself after the replica
-- running it was lost. Bounded so a turn that crashes its replica every time
-- ends up waiting for the user's Retry instead of looping.
-- Additive with a default: replicas on older code never read or write it.
SET LOCAL lock_timeout = '5s';
ALTER TABLE agent_conversation_turns
    ADD COLUMN IF NOT EXISTS resume_attempts SMALLINT NOT NULL DEFAULT 0;
