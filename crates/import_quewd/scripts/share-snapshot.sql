-- Read-only snapshot of quewd.com's review links for V2's /share page.
-- Run like manifest-snapshot.sql (08_DOCS/proof/quewd-v2/cutover-import), against
-- a restore of the saved dump or the live database with
-- default_transaction_read_only=on. One JSON line per link, kind "share".
-- Raw tokens never leave the database: only their SHA-256 (hex) is written.
-- Sound-library links (LIBRARY_*) are left out; V2 says those have moved.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
\copy (select json_build_object(
  'kind', 'share',
  'sha256', encode(sha256(convert_to(s.token, 'UTF8')), 'hex'),
  'scope', lower(s.scope::text),
  'title', coalesce(t.title, p.name, fo.name, b.name, ''),
  'expiresAt', s."expiresAt",
  'files', coalesce(case s.scope
    when 'TASK' then (
      select array_agg(v."fileId") from (
        select tv."fileId" from task_version tv
        where tv."fileId" is not null and tv."deletedAt" is null
          and (case when s."versionId" is not null then tv.id = s."versionId" else tv."taskId" = s."taskId" end)
        order by tv.number desc limit 1) v)
    when 'PROJECT' then (
      select array_agg(x.id order by x."createdAt") from (
        select f.id, f."createdAt" from file f
        where f."projectId" = s."projectId" and f."deletedAt" is null
        order by f."createdAt" limit 200) x)
    when 'FOLDER' then (
      select array_agg(x.id order by x."createdAt") from (
        select f.id, f."createdAt" from file f
        where f."folderId" = s."folderId" and f."deletedAt" is null
        order by f."createdAt" limit 200) x)
    when 'BRAND' then (
      select array_agg(x.id order by x."createdAt") from (
        select f.id, f."createdAt" from file f
        where f."brandId" = s."brandId" and f."deletedAt" is null
        order by f."createdAt" limit 200) x)
  end, '{}')
)::text
from share_link s
left join task t on t.id = s."taskId"
left join project p on p.id = s."projectId"
left join folder fo on fo.id = s."folderId"
left join brand b on b.id = s."brandId"
where s.scope in ('TASK', 'PROJECT', 'FOLDER', 'BRAND')
order by s.id) to 'out/manifest-shares.jsonl' with (format csv, quote e'\x01', delimiter e'\x02')
COMMIT;
