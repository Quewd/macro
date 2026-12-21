-- What a guest decided on a review link the owner sent (`/quewd/share/{token}`):
-- approve, or request revisions with a note. One row per decision, so the owner
-- sees the history on the review page. A link is approved at most once
-- (approval is final); revisions may be asked for any number of times before it.
-- New table only: nothing existing is rewritten or locked for long
-- (`quewd_share_link` is a few rows; the foreign key takes a brief lock on it).
-- Undo: DROP TABLE quewd_review_decision;
CREATE TABLE IF NOT EXISTS quewd_review_decision (
    id           uuid PRIMARY KEY,
    link_sha256  bytea NOT NULL REFERENCES quewd_share_link (token_sha256) ON DELETE CASCADE,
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

CREATE UNIQUE INDEX IF NOT EXISTS idx_quewd_review_decision_one_approval
    ON quewd_review_decision (link_sha256) WHERE decision = 'approved';
