-- What a guest decided on a review link the owner sent (`/quewd/share/{token}`):
-- approve, or request revisions with a note. One row per decision, so the owner
-- sees the history on the review page. A link is approved at most once
-- (approval is final); the app takes at most 50 requests for revisions per link.
-- Deleting a link keeps its decisions (the link column is set to NULL): they
-- stay in the file's history.
-- New table plus a backfill of approvals made before it existed (one row per
-- approved file link; `quewd_share_link` is a few rows). Nothing existing is
-- rewritten; the foreign key takes a brief lock on `quewd_share_link`.
-- Undo: DROP TABLE quewd_review_decision;
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS quewd_review_decision (
    id           uuid PRIMARY KEY,
    link_sha256  bytea REFERENCES quewd_share_link (token_sha256) ON DELETE SET NULL,
    owner_id     text NOT NULL,
    file_id      text NOT NULL,
    decision     text NOT NULL CHECK (decision IN ('approved', 'revisions')),
    name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    note         text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 2000),
    created_at   timestamptz NOT NULL DEFAULT now(),
    CHECK (decision = 'approved' OR note IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_quewd_review_decision_file
    ON quewd_review_decision (owner_id, file_id, created_at);

-- A link's requests, newest first; also serves the foreign key on delete.
CREATE INDEX IF NOT EXISTS idx_quewd_review_decision_link
    ON quewd_review_decision (link_sha256, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_quewd_review_decision_one_approval
    ON quewd_review_decision (link_sha256) WHERE decision = 'approved';

-- Approvals made before this table: the owner's review page reads them here.
-- The id is derived from the link, so running this twice adds nothing.
INSERT INTO quewd_review_decision (id, link_sha256, owner_id, file_id, decision, name, created_at)
SELECT md5(token_sha256)::uuid,
       token_sha256,
       owner_id,
       file_ids[1],
       'approved',
       left(COALESCE(NULLIF(btrim(approved_by), ''), 'Client'), 60),
       approved_at
FROM quewd_share_link
WHERE approved_at IS NOT NULL
  AND scope = 'file'
  AND owner_id IS NOT NULL
  AND file_ids[1] IS NOT NULL
ON CONFLICT DO NOTHING;
