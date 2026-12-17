-- no-transaction
-- Search over the person's imported files and folders (`GET /quewd/search`),
-- as the person sees them (their own edits under `local` first), separators
-- read as spaces, a space in front:
--   column 2, name and folder path: words of three letters or more, anywhere;
--   column 3, name only: one- and two-letter words, at the start of a word.
-- One index for both, so a query with both kinds of word is intersected in
-- one scan. Leads with stored_for_id so a word reads only that person's rows.
-- The expressions must stay exactly HAYSTACK and NAME_WORDS in
-- crates/import_quewd/src/drive.rs. pg_trgm and btree_gin come from earlier
-- migrations. Built without blocking writes; must stay a single statement
-- (see 20260818203925).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_foreign_entity_quewd_search_trgm
    ON foreign_entity USING gin (
        stored_for_id,
        (' ' || translate(lower(COALESCE(metadata->'local'->>'name', metadata->>'name', '') || ' ' || COALESCE(metadata->'local'->>'path', metadata->>'path', '')), '-_./()[],+', '          ')) gin_trgm_ops,
        (' ' || translate(lower(COALESCE(metadata->'local'->>'name', metadata->>'name', '')), '-_./()[],+', '          ')) gin_trgm_ops
    )
    WHERE foreign_entity_source = 'quewd';
