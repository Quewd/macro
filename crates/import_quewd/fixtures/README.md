Recorded 2026-12-09 from quewd.com/mcp, read-only calls:
- list_brands, list_library_folders, list_tasks (trimmed to 3), list_task_comments (answered `[]`), list_projects (array).
- get_library_file_url.json: real answer for one file, token redacted.
- list_library_files.json: the real answer shape read from quewd.com's code (2026-12-12, live c722533):
  `{"items":[...],"totalCount":N}`, at most 200 items per call. Paging (`parent_id`, `limit`, `offset`, answer
  `offset`/`nextOffset`) is quewd.com branch claude/mcp-library-paging; an answer without `nextOffset` that holds
  fewer than `totalCount` items fails the sync (Incomplete) instead of linking part of a folder.
- OAuth metadata checked: /.well-known/oauth-authorization-server lists registration_endpoint (dynamic client
  registration), S256 PKCE, auth method `none` (public client); scopes quewd.read, quewd.write, quewd.orders, quewd.generate.
