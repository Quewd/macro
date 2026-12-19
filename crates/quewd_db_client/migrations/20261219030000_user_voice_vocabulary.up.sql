-- A person's dictation dictionary and snippets, so they follow them to every
-- device. A missing row is both lists empty.
CREATE TABLE user_voice_vocabulary (
    user_id TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    dictionary TEXT NOT NULL DEFAULT '',
    snippets TEXT NOT NULL DEFAULT '',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
