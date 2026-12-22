import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendNativeDiagnostic } from './native-diagnostics';

vi.mock('./native-diagnostics', () => ({ sendNativeDiagnostic: vi.fn() }));
const reload = vi.fn();
beforeEach(() => {
  vi.resetModules();
  vi.mocked(sendNativeDiagnostic).mockReset().mockResolvedValue(undefined);
  reload.mockClear();
  sessionStorage.clear();
  vi.stubGlobal('window', { location: { reload } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('persists intent before native IPC and reloads only after acknowledgement', async () => {
  let acknowledge: (() => void) | undefined;
  vi.mocked(sendNativeDiagnostic).mockImplementation(
    () =>
      new Promise((resolve) => {
        acknowledge = resolve;
      })
  );
  const app = await import('./reload');
  app.reloadApp('failed_load_recovery');
  app.reloadApp('cache_replaced_automatic');
  expect(reload).not.toHaveBeenCalled();
  expect(sendNativeDiagnostic).toHaveBeenCalledOnce();
  const intent = app.consumeReloadIntent();
  expect(intent).toMatchObject({
    requested_reload_reason: 'failed_load_recovery',
  });
  expect(intent?.requested_reload_id).toHaveLength(36);
  expect(app.consumeReloadIntent()).toBeUndefined();
  acknowledge?.();
  await Promise.resolve();
  expect(reload).toHaveBeenCalledOnce();
});

it('telemetry or storage failure cannot prevent the requested reload', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('unavailable');
  });
  vi.mocked(sendNativeDiagnostic).mockRejectedValue(new Error('bridge gone'));
  const app = await import('./reload');
  app.reloadApp('update_accepted');
  await Promise.resolve();
  expect(reload).toHaveBeenCalledOnce();
});

it('does not attribute an old or malformed marker to a later startup', async () => {
  const app = await import('./reload');
  sessionStorage.setItem(
    'macro-pending-reload',
    JSON.stringify({
      reason: 'user_recovery',
      reloadId: crypto.randomUUID(),
      frontendInstanceId: crypto.randomUUID(),
      timestampMs: 1,
    })
  );
  expect(app.consumeReloadIntent(31 * 60_000)).toBeUndefined();
  sessionStorage.setItem('macro-pending-reload', '{');
  expect(app.consumeReloadIntent()).toBeUndefined();
});

it('does not delay an automatic reload beyond the synchronous idle decision', async () => {
  vi.mocked(sendNativeDiagnostic).mockImplementation(
    () => new Promise(() => {})
  );
  const app = await import('./reload');
  app.reloadApp('cache_replaced_automatic');
  expect(reload).toHaveBeenCalledOnce();
  expect(app.consumeReloadIntent()?.requested_reload_reason).toBe(
    'cache_replaced_automatic'
  );
});

it('a Reload pressed after a reload the browser dropped still reloads', async () => {
  const app = await import('./reload');
  app.reloadApp('cache_replaced_automatic', 1_000);
  await Promise.resolve();
  expect(reload).toHaveBeenCalledOnce();
  // The page was frozen in the background and never unloaded: the person
  // presses Reload a minute later.
  app.reloadApp('update_accepted', 61_000);
  await Promise.resolve();
  await Promise.resolve();
  expect(reload).toHaveBeenCalledTimes(2);
  // A person's press goes through even right after an automatic reload.
  app.reloadApp('cache_replaced_automatic', 70_000);
  app.reloadApp('user_recovery', 70_100);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  expect(reload).toHaveBeenCalledTimes(4);
  // Automatic reloads asked again within a moment are one.
  app.reloadApp('failed_load_recovery', 70_200);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  expect(reload).toHaveBeenCalledTimes(4);
});

describe('fresh load marker', () => {
  it('adds the marker, keeps the page, and strips it again', async () => {
    const app = await import('./reload');
    const url = app.freshPageUrl(
      'https://quewd.com/app/tasks?view=list#top',
      42
    );
    expect(url).toBe(
      'https://quewd.com/app/tasks?view=list&quewd-fresh=42#top'
    );
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: {
        href: 'https://quewd.com/app/tasks?view=list&quewd-fresh=42',
      },
      history: { state: { k: 1 }, replaceState },
    });
    app.stripFreshMarker();
    expect(replaceState).toHaveBeenCalledWith(
      { k: 1 },
      '',
      'https://quewd.com/app/tasks?view=list'
    );
  });

  it('a fresh reload goes to the marked address instead of reloading', async () => {
    const replace = vi.fn();
    vi.stubGlobal('window', {
      location: { reload, replace, href: 'https://quewd.com/app/home' },
    });
    const app = await import('./reload');
    app.reloadApp('user_recovery', Date.now(), { fresh: true });
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    expect(replace.mock.calls[0]?.[0]).toMatch(
      /^https:\/\/quewd\.com\/app\/home\?quewd-fresh=\d+$/
    );
  });
});
