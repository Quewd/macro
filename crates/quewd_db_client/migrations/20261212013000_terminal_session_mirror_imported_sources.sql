-- Chats imported on a user's Mac from ChatGPT (and Atlas), claude.ai and
-- grok.com data exports join the session list: listing only, no transcript.
ALTER TABLE terminal_session_mirror
    DROP CONSTRAINT terminal_session_mirror_source_check,
    ADD CONSTRAINT terminal_session_mirror_source_check
        CHECK (source IN ('claudeCode', 'codex', 'grok', 'chatGpt', 'claudeAi', 'grokChat'));
