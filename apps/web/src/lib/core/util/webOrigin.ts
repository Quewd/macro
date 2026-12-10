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

/**
 * The origin the deployed web app answers on today. Only for URLs a server or
 * provider allow-lists exactly (OAuth and checkout returns, crash-frame
 * rewriting); these move with the domain change (phase C).
 */
export function getLegacyAppOrigin(): string {
  if (isTauri()) {
    return import.meta.env.MODE === 'development'
      ? 'https://dev.macro.com'
      : 'https://macro.com';
  }
  return window.location.origin;
}
