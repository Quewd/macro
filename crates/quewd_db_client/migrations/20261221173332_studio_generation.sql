-- Studio's History: every picture, clip or voice a person made with a Studio
-- tool, newest first, so it follows them to every device. The media itself is
-- a static file (`url`); `document_id` is its copy in Assets, once saved there.
CREATE TABLE studio_generation (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    tool TEXT NOT NULL,
    model TEXT NOT NULL,
    media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video', 'audio')),
    prompt TEXT NOT NULL,
    aspect_ratio TEXT,
    url TEXT NOT NULL,
    static_file_id UUID,
    width INTEGER,
    height INTEGER,
    document_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- History reads one person's rows for one tool, newest first.
CREATE INDEX studio_generation_user_tool_created_idx
    ON studio_generation (user_id, tool, created_at DESC, id DESC);

-- The Assets folder Studio saves into, one per person, so every device uses
-- the same folder instead of making another.
CREATE TABLE studio_settings (
    user_id TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    assets_folder_id TEXT,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
