-- A link the owner sends for one video: the guest opens it with no account,
-- comments with a name, and can approve. Additive; the old rows are untouched.
-- Undo: DELETE FROM quewd_share_link WHERE scope = 'file';
--       ALTER TABLE quewd_share_link DROP COLUMN owner_id, DROP COLUMN approved_at, DROP COLUMN approved_by;
--       ALTER TABLE quewd_review_comment DROP COLUMN author_name;
--       and put the old scope check back (task, project, folder, brand).
ALTER TABLE quewd_share_link DROP CONSTRAINT IF EXISTS quewd_share_link_scope_check;
ALTER TABLE quewd_share_link ADD CONSTRAINT quewd_share_link_scope_check
    CHECK (scope IN ('task', 'project', 'folder', 'brand', 'file'));
ALTER TABLE quewd_share_link
    ADD COLUMN IF NOT EXISTS owner_id text,
    ADD COLUMN IF NOT EXISTS approved_at timestamptz,
    ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE quewd_review_comment ADD COLUMN IF NOT EXISTS author_name text;
