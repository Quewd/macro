import { beforeEach, describe, expect, it } from 'vitest';
import {
  isRestorableUrl,
  type LastUrlRestoreInput,
  lastUrlToRestore,
} from '../last-url-restore';
import { readLastUrl, writeLastUrl } from '../tab-persistence';

const launch = (
  overrides: Partial<LastUrlRestoreInput> = {}
): LastUrlRestoreInput => ({
  isDesktop: true,
  tabsEnabled: false,
  deepLinkDelivered: false,
  currentUrl: '/home',
  defaultUrl: '/home',
  saved: '/chat/0198c2f0-chat',
  ...overrides,
});

describe('lastUrlToRestore', () => {
  it('reopens a saved chat on the default page, exactly once per decision', () => {
    expect(lastUrlToRestore(launch())).toBe('/chat/0198c2f0-chat');
    expect(lastUrlToRestore(launch({ currentUrl: '/' }))).toBe(
      '/chat/0198c2f0-chat'
    );
  });

  it('lets a pending deep link win', () => {
    expect(lastUrlToRestore(launch({ deepLinkDelivered: true }))).toBe(
      undefined
    );
  });

  it('skips sign-in, welcome and onboarding pages', () => {
    for (const saved of [
      '/welcome',
      '/app/welcome',
      '/login?next=%2Fmail',
      '/onboarding?step=plan',
      '/onboarding/contacts',
      '/signup',
    ]) {
      expect(lastUrlToRestore(launch({ saved }))).toBeUndefined();
    }
  });

  it('never restores on the web', () => {
    expect(lastUrlToRestore(launch({ isDesktop: false }))).toBeUndefined();
  });

  it('leaves restoring to desktop tabs when they are on', () => {
    expect(lastUrlToRestore(launch({ tabsEnabled: true }))).toBeUndefined();
  });

  it('stays put off the default page or with nothing saved', () => {
    expect(lastUrlToRestore(launch({ currentUrl: '/mail' }))).toBeUndefined();
    expect(lastUrlToRestore(launch({ saved: undefined }))).toBeUndefined();
    expect(lastUrlToRestore(launch({ saved: '/home' }))).toBeUndefined();
  });
});

describe('isRestorableUrl', () => {
  it('accepts app pages and rejects the root and auth routes', () => {
    expect(isRestorableUrl('/chat/abc?x=1')).toBe(true);
    expect(isRestorableUrl('/mail')).toBe(true);
    expect(isRestorableUrl('/')).toBe(false);
    expect(isRestorableUrl('/app')).toBe(false);
    expect(isRestorableUrl('https://quewd.com/chat')).toBe(false);
    expect(isRestorableUrl('/welcome')).toBe(false);
  });
});

describe('last URL storage', () => {
  beforeEach(() => localStorage.clear());

  it('round-trips per user under quewd:desktop:last-url', () => {
    writeLastUrl('user-a', '/chat/1');
    expect(readLastUrl('user-a')).toBe('/chat/1');
    expect(readLastUrl('user-b')).toBeUndefined();
    expect(
      Object.keys(localStorage).some((key) =>
        key.startsWith('quewd:desktop:last-url:')
      )
    ).toBe(true);
  });

  it('ignores a corrupt value', () => {
    localStorage.setItem('quewd:desktop:last-url:user-a', '{nope');
    expect(readLastUrl('user-a')).toBeUndefined();
  });
});
