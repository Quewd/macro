-- Quips handles made from an email address. Sign-up could store the email
-- as the account's name, and the first Quips visit made the handle from that
-- name with its punctuation stripped ("odd@example.com" -> "oddexamplecom",
-- or the first 13 characters and "_" plus 6 hex on a clash), which shows part
-- of the email to everyone. New handles never come from an email any more;
-- this renames the ones already made to a neutral member_<hex>, unique like
-- every handle. Only handles that match the owner's email (or a name that is
-- an email) that way change; every other handle stays.

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    leaked record;
    candidate text;
    width int;
BEGIN
    FOR leaked IN
        SELECT p.id, p.user_id
        FROM quip_profile p
        JOIN "User" u ON u.id = p.user_id
        LEFT JOIN macro_user_info i ON i.macro_user_id = u.macro_user_id
        CROSS JOIN LATERAL (
            SELECT lower(regexp_replace(source, '[^a-zA-Z0-9]', '', 'g')) AS stripped
            FROM (VALUES
                (u.email),
                (CASE WHEN concat_ws('', i.first_name, i.last_name) LIKE '%@%'
                      THEN concat_ws('', i.first_name, i.last_name) END)
            ) AS sources (source)
            WHERE source IS NOT NULL
        ) AS email
        WHERE length(email.stripped) >= 3
          AND (
              p.handle = left(email.stripped, 15)
              OR p.handle ~ ('^' || left(email.stripped, 13) || '_[0-9a-f]{6}$')
          )
        GROUP BY p.id, p.user_id
        ORDER BY p.id
    LOOP
        -- member_ and 6 hex of the account id; longer while that is taken.
        width := 6;
        LOOP
            candidate := 'member_' || left(md5(leaked.user_id), width);
            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM quip_profile WHERE handle = candidate
            );
            width := width + 1;
            IF width > 13 THEN
                candidate := 'member_' || left(md5(leaked.user_id || leaked.id::text), 13);
                EXIT;
            END IF;
        END LOOP;
        UPDATE quip_profile SET handle = candidate WHERE id = leaked.id;
    END LOOP;
END
$$;
