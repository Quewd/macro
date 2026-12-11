-- Teams that got the old fallback slug take the one their name gives under the
-- current rule (teams::domain::model::team_slug_from_name): keep ASCII letters
-- and word breaks, cut to 20 characters, upper-case, join words with '_', and
-- fall back to QUEWD when no letters remain. New rows default to QUEWD.
UPDATE team
SET slug = COALESCE(
    NULLIF(
        btrim(
            regexp_replace(
                upper(
                    rtrim(
                        left(
                            btrim(
                                regexp_replace(
                                    regexp_replace(name, '[^A-Za-z_ \t\n\f\r-]', ' ', 'g'),
                                    '[ \t\n\f\r]+', ' ', 'g'
                                ),
                                ' \t\n\f\r'
                            ),
                            20
                        ),
                        '_- '
                    )
                ),
                '[_ \t\n\f\r-]+', '_', 'g'
            ),
            '_'
        ),
        ''
    ),
    'QUEWD'
)
WHERE slug = 'MACRO';

ALTER TABLE team ALTER COLUMN slug SET DEFAULT 'QUEWD';
