import {
  createRoutesManifest,
  defineRoute,
  defineRoutes,
} from '@app/lib/split-router';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  isRestorableRoute,
  opensWithoutSideEffects,
  readDesktopRoute,
  saveDesktopRoute,
  takeLaunchRoute,
} from './desktop-last-route';

// Explore opts in to agent navigation; a call and a new email do not.
const ROUTES = createRoutesManifest(
  defineRoutes({
    definitions: [
      defineRoute({
        id: 'app',
        children: [
          defineRoute({
            id: 'explore',
            path: 'explore',
            info: { navigableByAgent: true },
          }),
          defineRoute({ id: 'call', path: 'call/:callId' }),
          defineRoute({ id: 'mail-compose', path: 'email/new' }),
        ],
      }),
    ],
    defaultRoute: () => ({ matches: [{ id: 'app', params: {} }] }),
  })
);

describe('desktop last route', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps in-app places and drops the entry and sign-in pages', () => {
    expect(isRestorableRoute('/home?preview=abc')).toBe(true);
    expect(isRestorableRoute('/messages/channel/1#m2')).toBe(true);
    expect(isRestorableRoute('/')).toBe(false);
    expect(isRestorableRoute('/?upgrade=true')).toBe(false);
    expect(isRestorableRoute('/welcome')).toBe(false);
    expect(isRestorableRoute('/login?next=/home')).toBe(false);
    expect(isRestorableRoute('/onboarding/step')).toBe(false);
    expect(isRestorableRoute('//evil.example/home')).toBe(false);
    expect(isRestorableRoute('https://evil.example/home')).toBe(false);
    expect(isRestorableRoute('/welcomepack')).toBe(true);
  });

  it('does not reopen invites, connect handoffs or a fresh composer', () => {
    expect(isRestorableRoute('/invite?token=t')).toBe(false);
    expect(isRestorableRoute('/channel-invite?c=1')).toBe(false);
    expect(isRestorableRoute('/connect/github')).toBe(false);
    expect(isRestorableRoute('/email/new')).toBe(false);
    expect(isRestorableRoute('/routines/new?x=1')).toBe(false);
    expect(isRestorableRoute('/news')).toBe(true);
    expect(isRestorableRoute('/call/abc')).toBe(true);
  });

  it('saves per user and ignores pages it would not reopen', () => {
    saveDesktopRoute('a', '/assets/folder');
    saveDesktopRoute('a', '/login');
    saveDesktopRoute('b', '/explore');
    expect(readDesktopRoute('a')).toBe('/assets/folder');
    expect(readDesktopRoute('b')).toBe('/explore');
    expect(readDesktopRoute('c')).toBeUndefined();
  });

  it('reopens the saved route once per run', () => {
    saveDesktopRoute('a', '/explore');
    expect(takeLaunchRoute('a', ROUTES)).toBe('/explore');
    expect(takeLaunchRoute('a', ROUTES)).toBeUndefined();
    // A relaunch starts a new session.
    sessionStorage.clear();
    expect(takeLaunchRoute('a', ROUTES)).toBe('/explore');
  });

  it('opens the default page when nothing was saved', () => {
    expect(takeLaunchRoute('a', ROUTES)).toBeUndefined();
  });

  it('reopens only routes agents may open, so no side effects run', () => {
    expect(opensWithoutSideEffects(ROUTES, '/explore?x=1')).toBe(true);
    expect(opensWithoutSideEffects(ROUTES, '/call/c1')).toBe(false);
    expect(opensWithoutSideEffects(ROUTES, '/unknown')).toBe(false);
    saveDesktopRoute('a', '/call/c1');
    expect(takeLaunchRoute('a', ROUTES)).toBeUndefined();
  });

  it('opens nothing saved without a route table to check it against', () => {
    saveDesktopRoute('a', '/explore');
    expect(takeLaunchRoute('a')).toBeUndefined();
  });
});
