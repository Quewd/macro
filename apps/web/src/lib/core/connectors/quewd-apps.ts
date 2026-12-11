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

/** Whether `id` can connect here; ids that need no Quewd app always can. */
export function isIntegrationReady(
  id: string,
  raw: string | undefined = import.meta.env.VITE_QUEWD_INTEGRATIONS_READY
): boolean {
  if (!(id in NEEDS_QUEWD_APP)) return true;
  return readyIntegrations(raw).has(id);
}

/**
 * Whether a catalog app (by slug) can be connected: a gated app by its own
 * switch, any other by Pipedream's, which connects it.
 */
export function canConnectApp(
  slug: string,
  raw: string | undefined = import.meta.env.VITE_QUEWD_INTEGRATIONS_READY
): boolean {
  const id = slug in NEEDS_QUEWD_APP ? slug : 'catalog';
  return isIntegrationReady(id, raw);
}
