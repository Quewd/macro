-- How iQ, the built-in assistant, looks for each user: the character, form,
-- face, gear and animal they picked. One row per user so the choice follows
-- them to every device. A missing row means the default character.
CREATE TABLE user_iq_character (
    user_id TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    "character" JSONB NOT NULL CHECK (jsonb_typeof("character") = 'object'),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
