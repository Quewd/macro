import { createUserScopedStorage } from '@core/util/userScopedStorage';

/**
 * The desktop app reopens where the person left it, as other desktop apps do:
 * every in-app route is saved per user, and the first time the app opens at
 * `/` in this run it goes there instead of the default page. Later visits to
 * `/` (the logo, a sign-in) still land on the default page.
 */

const routes = createUserScopedStorage('quewd:desktop:last-route');
/** Set once this run has used the saved route; session storage resets on relaunch. */
const LAUNCH_TAKEN_KEY = 'quewd:desktop:launch-route-taken';

/**
 * Pages that are not a place to come back to: the entry redirect, sign-in,
 * invite and connect handoffs, and one-off composers (`.../new`).
 */
const NOT_RESTORABLE =
  /^\/(welcome|login|logout|signup|auth|onboarding|invite|team-invite|channel-invite|connect|mobile-email-signup)(\/|$|\?|#)/;
const COMPOSER = /\/new(\/|$|\?|#)/;

/** Whether `href` (path, search and hash) is an in-app place worth reopening. */
export function isRestorableRoute(href: string): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  const path = href.split(/[?#]/, 1)[0] ?? '';
  if (path === '/' || path === '') return false;
  return !NOT_RESTORABLE.test(href) && !COMPOSER.test(path);
}

export function saveDesktopRoute(userId: string, href: string): void {
  if (!isRestorableRoute(href)) return;
  routes.write(userId, href);
}

export function readDesktopRoute(userId: string): string | undefined {
  const saved = routes.read(userId);
  return saved && isRestorableRoute(saved) ? saved : undefined;
}

/**
 * The saved route for this launch, at most once per run; afterwards, and
 * when nothing is saved, undefined.
 */
export function takeLaunchRoute(userId: string): string | undefined {
  if (launchTaken()) return;
  markLaunchTaken();
  return readDesktopRoute(userId);
}

function launchTaken(): boolean {
  try {
    return sessionStorage.getItem(LAUNCH_TAKEN_KEY) === '1';
  } catch {
    return true;
  }
}

function markLaunchTaken(): void {
  try {
    sessionStorage.setItem(LAUNCH_TAKEN_KEY, '1');
  } catch {
    // Without session storage the default page opens, as before.
  }
}
