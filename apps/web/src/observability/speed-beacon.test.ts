import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiShape, browserLabel, screenName } from './speed-beacon';

const HANDLE = ['jane.doe', 'example.test'].join('@');

describe('speed beacon privacy', () => {
  it('names a screen by its first plain path word only', () => {
    expect(screenName('/app')).toBe('home');
    expect(screenName('/app/explore')).toBe('explore');
    expect(screenName('/app/assets/folder/1234')).toBe('assets');
    expect(screenName('/app/p/someone')).toBe('other');
    expect(screenName('/app/some-person-slug')).toBe('other');
  });

  it('never lets an id or odd segment through as a screen name', () => {
    expect(screenName('/app/0198f3a2-aaaa')).toBe('other');
    expect(screenName(`/app/${HANDLE}`)).toBe('other');
    expect(screenName('/app/Some Project')).toBe('other');
  });

  it('strips ids and query strings from API shapes', () => {
    expect(apiShape('https://quewd.com/dss/items/soup/graphql?x=secret')).toBe(
      'dss'
    );
    expect(apiShape('https://x/preview/johnsmith')).toBe('preview');
    expect(apiShape('https://quewd.com/dss/0198f3a2/comments')).toBe('dss');
    expect(apiShape(`https://quewd.com/auth/${HANDLE}`)).toBe('auth');
    expect(apiShape('https://quewd.com/some-handle/profile')).toBe('x');
  });

  it('keeps only browser family, major version and OS', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
    expect(browserLabel(ua)).toBe('safari17-mac');
    expect(
      browserLabel('Mozilla/5.0 (Linux; Android 14) Chrome/124.0.0.0 Mobile')
    ).toBe('chrome124-android');
  });
});

describe('speed beacon sending', () => {
  const beaconCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls.map(([url]) => String(url));

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 }))
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends one load summary however often the tab is hidden', async () => {
    const { startSpeedBeacon } = await import('./speed-beacon');
    startSpeedBeacon({ sendFromLocalhost: true });
    vi.advanceTimersByTime(21_000);
    const hide = () => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    hide();
    hide();
    const calls = beaconCalls(vi.mocked(fetch) as never);
    expect(calls.filter((u) => u.includes('k=load'))).toHaveLength(1);
    expect(calls.filter((u) => u.includes('k=end'))).toHaveLength(0);
  });

  it('sends an early summary on hide once, and never again at 20 s', async () => {
    const { startSpeedBeacon } = await import('./speed-beacon');
    startSpeedBeacon({ sendFromLocalhost: true });
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(30_000);
    const calls = beaconCalls(vi.mocked(fetch) as never);
    expect(calls.filter((u) => u.includes('k=load'))).toHaveLength(1);
  });

  it('goes to the app path on its own origin and carries no cookie', async () => {
    const { startSpeedBeacon, BEACON_PATH } = await import('./speed-beacon');
    startSpeedBeacon({ sendFromLocalhost: true });
    vi.advanceTimersByTime(21_000);
    const [url, init] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(String(url)).toContain(`${location.origin}${BEACON_PATH}?v=1`);
    expect((init as RequestInit).credentials).toBe('omit');
    expect((init as RequestInit).referrerPolicy).toBe('no-referrer');
    expect(String(url)).not.toMatch(/@|%40/);
  });

  it('sends nothing from localhost unless told to', async () => {
    const { startSpeedBeacon } = await import('./speed-beacon');
    startSpeedBeacon();
    vi.advanceTimersByTime(21_000);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});
