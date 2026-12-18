-- Timestamped comments on a video's review page (`/quewd/review-comments`).
-- A comment belongs to the person whose file it is: they see them all on the
-- review page, on the web, the desktop app and the phone. Additive only;
-- undo is `DROP TABLE quewd_review_comment`.
CREATE TABLE IF NOT EXISTS quewd_review_comment (
    id          uuid PRIMARY KEY,
    owner_id    text NOT NULL,
    file_id     text NOT NULL,
    at_seconds  double precision,
    body        text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quewd_review_comment_file
    ON quewd_review_comment (owner_id, file_id, created_at);
