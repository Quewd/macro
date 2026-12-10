-- quewd.com is first-party: its MCP server (OAuth 2.1, dynamic client
-- registration, PKCE) is the app's source for Library folders and files,
-- brands (clients) and tasks. Overlaying the slug at the server URL makes a
-- user's connection to https://quewd.com/mcp count as the app `quewd`, so
-- readers find it with `connections_to` like any other overlaid app.
INSERT INTO mcp_overlays (app_slug, server_url)
VALUES ('quewd', 'https://quewd.com/mcp')
ON CONFLICT (app_slug) DO UPDATE SET server_url = EXCLUDED.server_url;
