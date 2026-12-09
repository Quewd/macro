Recorded 2026-12-09 from quewd.com/mcp, read-only calls:
- list_brands, list_library_folders, list_tasks (trimmed to 3), list_task_comments (answered `[]`), list_projects (array).
- get_library_file_url.json: real answer for one file, token redacted.
- The file record inside list_library_files.json (id, name, mime, size, width, height, durationSec, fps) is the real
  file shape taken from list_tasks versions[].file and get_library_file_url. The `{"files":[...]}` wrapper and `folderId`
  are NOT verified: list_library_files timed out on every call (7 tries, 2026-12-09, with folder_path, folderId and
  search). The reader therefore accepts a bare array or {"files":[...]} and fails loudly on anything else.
- OAuth metadata checked: /.well-known/oauth-authorization-server lists registration_endpoint (dynamic client
  registration), S256 PKCE, auth method `none` (public client); scopes quewd.read, quewd.write, quewd.orders, quewd.generate.
