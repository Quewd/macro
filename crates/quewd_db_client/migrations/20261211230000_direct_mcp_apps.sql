-- Apps that connect to their vendor's own MCP server, with or without
-- Pipedream. Each row below was checked 2026-12-11 the way the native source
-- connects (outbound/native/oauth.rs): an unauthenticated MCP initialize
-- answered 401, the protected-resource and authorization-server metadata
-- were read, and the server accepted Quewd's client through the
-- authorization request with the cloud's redirect URI, by client ID metadata
-- document where advertised, else by dynamic client registration. Probe and
-- results: 08_DOCS/proof/quewd-v2/connect-accounts/plugins (quewd-hq).
--
-- display_name lists the app in Quewd's own catalog, which is the catalog
-- when Pipedream is not configured (rows without a name are not listed
-- there; nobody re-checked them).
--
-- only_without_pipedream marks an app whose Pipedream grant backs an
-- importer or sync (Linear, Notion and Jira imports, the ClickUp importer,
-- Granola sync), or that Pipedream users already connect there (Confluence
-- shares Jira's Atlassian server; Zapier, Mailchimp): with Pipedream configured the row is ignored and the app
-- stays Pipedream's, as 20261025185037 requires; without Pipedream there is
-- no grant to back the importer, and the vendor's server gives Q the app's
-- tools. A deployment that later configures Pipedream hands these apps back
-- to Pipedream; their users connect them again there.
ALTER TABLE mcp_overlays
    ADD COLUMN IF NOT EXISTS display_name TEXT,
    ADD COLUMN IF NOT EXISTS only_without_pipedream BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO mcp_overlays (app_slug, server_url, display_name, only_without_pipedream) VALUES
    ('linear', 'https://mcp.linear.app/mcp', 'Linear', true),
    ('notion', 'https://mcp.notion.com/mcp', 'Notion', true),
    ('jira', 'https://mcp.atlassian.com/v1/mcp', 'Jira', true),
    ('confluence', 'https://mcp.atlassian.com/v1/mcp', 'Confluence', true),
    ('granola', 'https://mcp.granola.ai/mcp', 'Granola', true),
    ('clickup', 'https://mcp.clickup.com/mcp', 'ClickUp', true),
    ('stripe', 'https://mcp.stripe.com', 'Stripe', false),
    ('posthog', 'https://mcp.posthog.com/mcp', 'PostHog', false),
    ('sentry', 'https://mcp.sentry.dev/mcp', 'Sentry', false),
    ('zapier', 'https://mcp.zapier.com/api/mcp/mcp', 'Zapier', true),
    ('airtable_oauth', 'https://mcp.airtable.com/mcp', 'Airtable', false),
    ('monday', 'https://mcp.monday.com/mcp', 'monday.com', false),
    ('webflow', 'https://mcp.webflow.com/mcp', 'Webflow', false),
    ('wix_api_key', 'https://mcp.wix.com/mcp', 'Wix', false),
    ('cloudflare_api_key', 'https://mcp.cloudflare.com/mcp', 'Cloudflare', false),
    ('vercel_token_auth', 'https://mcp.vercel.com', 'Vercel', false),
    ('netlify', 'https://mcp.netlify.com/mcp', 'Netlify', false),
    ('supabase_management_api', 'https://mcp.supabase.com/mcp', 'Supabase', false),
    ('neon_postgres', 'https://mcp.neon.tech/mcp', 'Neon', false),
    ('paypal', 'https://mcp.paypal.com/mcp', 'PayPal', false),
    ('calendly_v2', 'https://mcp.calendly.com', 'Calendly', false),
    ('todoist', 'https://ai.todoist.net/mcp', 'Todoist', false),
    ('trello', 'https://mcp.trello.com/v1', 'Trello', false),
    ('zendesk', 'https://mcp.zendesk.com/mcp', 'Zendesk', false),
    ('close', 'https://mcp.close.com/mcp', 'Close', false),
    ('fireflies', 'https://mcp.fireflies.ai/mcp', 'Fireflies', false),
    ('miro_custom_app', 'https://mcp.miro.com/', 'Miro', false),
    ('gitlab', 'https://gitlab.com/api/v4/mcp', 'GitLab', false),
    ('datadog', 'https://mcp.datadoghq.com/v1/mcp', 'Datadog', false),
    ('mailchimp', 'https://mcp.mailchimp.com/mcp', 'Mailchimp', true)
ON CONFLICT (app_slug) DO UPDATE SET
    server_url = EXCLUDED.server_url,
    display_name = EXCLUDED.display_name,
    only_without_pipedream = EXCLUDED.only_without_pipedream;

-- Two seeded servers moved (Vercel's /v1/mcp answers 410; Miro's /mcp
-- refuses Quewd's client): a user's row follows to the new URL, keeping its
-- grant, unless they already hold the new one. Re-runnable.
UPDATE mcp_servers AS old
SET url = 'https://mcp.vercel.com', updated_at = NOW()
WHERE old.url = 'https://mcp.vercel.com/v1/mcp'
  AND NOT EXISTS (
      SELECT 1 FROM mcp_servers held
      WHERE held.user_id = old.user_id AND held.url = 'https://mcp.vercel.com'
  );

UPDATE mcp_servers AS old
SET url = 'https://mcp.miro.com/', updated_at = NOW()
WHERE old.url = 'https://mcp.miro.com/mcp'
  AND NOT EXISTS (
      SELECT 1 FROM mcp_servers held
      WHERE held.user_id = old.user_id AND held.url = 'https://mcp.miro.com/'
  );
