-- quewd.com's review links (/share/<token>), carried over by reference so an
-- old link plays in V2. Only the SHA-256 of the token is kept: the row finds
-- the shared files, it cannot be turned back into a working link. The files
-- are quewd file ids; they play through the import's link rows
-- (foreign_entity, source 'quewd') and the owner's Quewd connection.
CREATE TABLE quewd_share_link (
    token_sha256 BYTEA PRIMARY KEY CHECK (octet_length(token_sha256) = 32),
    -- task | project | folder | brand (quewd.com's ShareScope)
    scope TEXT NOT NULL CHECK (scope IN ('task', 'project', 'folder', 'brand')),
    title TEXT NOT NULL,
    -- quewd file ids in the order the old page showed them; may be empty.
    file_ids TEXT[] NOT NULL DEFAULT '{}',
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
