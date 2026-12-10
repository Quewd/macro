import { isTauri } from './platform';

/**
 * Public origin of the Quewd web app. Links copied or shared from the desktop
 * app (Qonnect invites, booking links, "Copy link") use it, so they open
 * Quewd for whoever receives them. A build can point it elsewhere with
 * `VITE_QUEWD_WEB_ORIGIN` (e.g. a staging host).
 */
export const QUEWD_WEB_ORIGIN: string =
  import.meta.env.VITE_QUEWD_WEB_ORIGIN || 'https://quewd.com';

export function getWebOrigin(): string {
  if (isTauri()) return QUEWD_WEB_ORIGIN;
  return window.location.origin;
}
