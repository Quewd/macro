-- A client's portal: a private link the owner sends one client (a brand). The
-- client opens it with no account and sees only the files in that client's
-- Assets folder (`Clients/<name>`), each opening the guest review page. The
-- folder is pinned when the link is made, so no other client's folder can
-- ever be read through it.
-- Only the SHA-256 of the token is kept. Making a new link revokes the old one.
-- New tables only: nothing existing is rewritten or locked.
-- Undo: DROP TABLE quewd_portal_review; DROP TABLE quewd_portal_link;
CREATE TABLE IF NOT EXISTS quewd_portal_link (
    token_sha256 bytea PRIMARY KEY CHECK (octet_length(token_sha256) = 32),
    owner_id     text NOT NULL,
    brand_id     text NOT NULL,
    folder_id    text NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    revoked_at   timestamptz
);

-- At most one live link per client, and per folder.
CREATE UNIQUE INDEX IF NOT EXISTS idx_quewd_portal_link_live
    ON quewd_portal_link (owner_id, brand_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_quewd_portal_link_live_folder
    ON quewd_portal_link (owner_id, folder_id) WHERE revoked_at IS NULL;

-- The review links a portal opened (rows of `quewd_share_link`), so revoking
-- the portal also closes them.
CREATE TABLE IF NOT EXISTS quewd_portal_review (
    portal_sha256 bytea NOT NULL REFERENCES quewd_portal_link (token_sha256) ON DELETE CASCADE,
    share_sha256  bytea NOT NULL REFERENCES quewd_share_link (token_sha256) ON DELETE CASCADE,
    PRIMARY KEY (portal_sha256, share_sha256)
);

-- A review page asks whether its link came from a portal.
CREATE INDEX IF NOT EXISTS idx_quewd_portal_review_share
    ON quewd_portal_review (share_sha256);
