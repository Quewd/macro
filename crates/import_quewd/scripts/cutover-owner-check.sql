-- Read-only. Stops (psql exits non-zero via a forced error, ON_ERROR_STOP) unless :owner exists in V2 AND is the stored_for_id that owns the
-- imported quewd.com files. Ids and counts only. Run: psql -v owner='macro|<email>' -f cutover-owner-check.sql
BEGIN READ ONLY;
SELECT (SELECT count(*) FROM "User" WHERE id = :'owner') AS user_rows,
       (SELECT count(*) FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id = :'owner') AS owned_quewd_links,
       (SELECT count(DISTINCT stored_for_id) FROM foreign_entity WHERE foreign_entity_source='quewd') AS quewd_link_owners \gset
SELECT (:user_rows = 1 AND :owned_quewd_links > 0) AS owner_ok \gset
\echo owner_check user_rows=:user_rows owned_quewd_links=:owned_quewd_links quewd_link_owners=:quewd_link_owners ok=:owner_ok
\if :owner_ok
\else
  \echo STOP: this owner id is not an account that owns the imported quewd.com files. Do not import.
  SELECT 1/0 AS owner_check_failed;
\endif
ROLLBACK;
