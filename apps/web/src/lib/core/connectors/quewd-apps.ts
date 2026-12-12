/**
 * Integrations whose Connect needs an app registered under Quewd's own name
 * (an OAuth client id and secret, or a Pipedream project). Until one is,
 * surfaces say "Coming soon" instead of offering a Connect that fails.
 * `catalog` stands for Pipedream itself: the app directory and every app
 * connected through it.
 */
export const NEEDS_QUEWD_APP = {
  gmail: 'a Google OAuth client with the Gmail and Calendar scopes',
  outlook: 'a Microsoft Entra app with the Mail and Calendar scopes',
  github: 'a GitHub OAuth app and a GitHub App (pull request sync)',
  slack: 'a Pipedream Connect project (or a Slack app)',
  linear: 'a Pipedream Connect project (or a Linear OAuth app)',
  notion: 'a Pipedream Connect project (or a Notion integration)',
  granola: 'a Pipedream Connect project',
  catalog: 'a Pipedream Connect project (the app directory)',
} as const;

export const COMING_SOON = 'Coming soon';

/**
 * Which gated integrations are switched on, from a comma list of ids or
 * `all`. Unset means none: no Quewd app is registered yet.
 */
export function readyIntegrations(
  raw: string | undefined
): ReadonlySet<string> {
  const ids = (raw ?? '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (ids.includes('all')) return new Set(Object.keys(NEEDS_QUEWD_APP));
  return new Set(ids);
}

/** What the server can connect, from `GET /connectors/availability`. */
export type ServerAvailability = { apps: boolean; github: boolean };

/**
 * Integrations the server answers for: GitHub through its account link,
 * the rest through Pipedream. A build switch cannot turn these on, because
 * a Connect the server has no credentials for only fails.
 */
const SERVER_GATED: Partial<Record<string, keyof ServerAvailability>> = {
  github: 'github',
  slack: 'apps',
  linear: 'apps',
  notion: 'apps',
  granola: 'apps',
  catalog: 'apps',
};

/**
 * Whether `id` can connect here. Ids that need no Quewd app always can;
 * Pipedream apps and GitHub when `server` says so (unknown reads as no);
 * the inboxes by the build switch.
 */
export function isIntegrationReady(
  id: string,
  raw: string | undefined = import.meta.env.VITE_QUEWD_INTEGRATIONS_READY,
  server?: ServerAvailability
): boolean {
  if (!(id in NEEDS_QUEWD_APP)) return true;
  const gate = SERVER_GATED[id];
  if (gate) return server?.[gate] ?? false;
  return readyIntegrations(raw).has(id);
}

/**
 * Whether a catalog app (by slug) can be connected: a gated app by its own
 * gate, any other by Pipedream's, which connects it.
 */
export function canConnectApp(
  slug: string,
  raw: string | undefined = import.meta.env.VITE_QUEWD_INTEGRATIONS_READY,
  server?: ServerAvailability
): boolean {
  const id = slug in NEEDS_QUEWD_APP ? slug : 'catalog';
  return isIntegrationReady(id, raw, server);
}
