import { beforeEach, describe, expect, it } from 'vitest';
import {
  isRestorableRoute,
  readDesktopRoute,
  saveDesktopRoute,
  takeLaunchRoute,
} from './desktop-last-route';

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
    expect(takeLaunchRoute('a')).toBe('/explore');
    expect(takeLaunchRoute('a')).toBeUndefined();
    // A relaunch starts a new session.
    sessionStorage.clear();
    expect(takeLaunchRoute('a')).toBe('/explore');
  });

  it('opens the default page when nothing was saved', () => {
    expect(takeLaunchRoute('a')).toBeUndefined();
  });
});
