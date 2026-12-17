-- no-transaction
-- Search words of one or two letters match the start of a word in the name
-- only (`GET /quewd/search`), as Drive does. The expression must stay exactly
-- NAME_WORDS in crates/import_quewd/src/drive.rs. Built without blocking
-- writes; must stay a single statement (see 20260818203925).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_foreign_entity_quewd_name_trgm
    ON foreign_entity USING gin (
        stored_for_id,
        (' ' || translate(lower(COALESCE(metadata->'local'->>'name', metadata->>'name', '')), '-_./()[],+', '          ')) gin_trgm_ops
    )
    WHERE foreign_entity_source = 'quewd';
