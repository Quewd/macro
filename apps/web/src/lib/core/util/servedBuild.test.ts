import { describe, expect, it, vi } from 'vitest';
import {
  appShellFingerprint,
  newerBuildServed,
  REPAIR_LIMIT_MS,
  repairBeforeReload,
  repairBrokenAppFiles,
  servedShellFingerprint,
} from './servedBuild';

const shell = (entry: string) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width">
<link rel="modulepreload" href="/app/vendor-1-DPiYUlDn.js">
<link rel="stylesheet" href="/app/assets/startup-app-2-zdQCL9Rh.css">
<link rel="manifest" href="/app/manifest.json">
</head><body><script type="module" src="/app/${entry}"></script></body></html>`;

const parse = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html');

const respond = (body: string, type: string, ok = true) =>
  ({
    ok,
    headers: new Headers({ 'content-type': type }),
    text: async () => body,
  }) as unknown as Response;

describe('appShellFingerprint', () => {
  it('names a build by its hashed files only', () => {
    expect(appShellFingerprint(parse(shell('app-DiyCcMoG.js')))).toBe(
      '/app/app-DiyCcMoG.js'
    );
    expect(appShellFingerprint(parse(shell('app-DiyCcMoG.js')))).not.toBe(
      appShellFingerprint(parse(shell('app-Xq81Lm0p.js')))
    );
  });
});

describe('appShellFingerprint on a running page', () => {
  it('ignores the preload and style links screens add as they load', () => {
    const running = parse(shell('app-DiyCcMoG.js'));
    for (const href of [
      '/app/agents-view-B1u2Xk9a.js',
      '/app/assets/agents-view-Q8wLm2Zx.css',
    ]) {
      const link = running.createElement('link');
      link.rel = href.endsWith('.css') ? 'stylesheet' : 'modulepreload';
      link.href = href;
      running.head.append(link);
    }
    expect(appShellFingerprint(running)).toBe(
      appShellFingerprint(parse(shell('app-DiyCcMoG.js')))
    );
  });
});

describe('newerBuildServed', () => {
  const running = appShellFingerprint(parse(shell('app-DiyCcMoG.js')));

  it('is undefined while the server serves this same build', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(shell('app-DiyCcMoG.js'), 'text/html')
    );
    const served = () => servedShellFingerprint(fetchImpl);
    expect(await newerBuildServed(running, served)).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith(
      '/app/',
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it('names the newer build once the server serves another', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(shell('app-Xq81Lm0p.js'), 'text/html')
    );
    expect(
      await newerBuildServed(running, () => servedShellFingerprint(fetchImpl))
    ).toContain('/app/app-Xq81Lm0p.js');
  });

  it('is undefined when the server cannot be read', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Load failed');
    });
    const failing = vi.fn(async () => respond('busy', 'text/html', false));
    expect(
      await newerBuildServed(running, () => servedShellFingerprint(offline))
    ).toBeUndefined();
    expect(
      await newerBuildServed(running, () => servedShellFingerprint(failing))
    ).toBeUndefined();
  });
});

describe('repairBrokenAppFiles', () => {
  it('loads again a file the browser kept as a page, and leaves good ones', async () => {
    const broken = 'https://quewd.com/app/agents-view-B1u2Xk9a.js';
    const good = 'https://quewd.com/app/vendor-1-DPiYUlDn.js';
    const absent = 'https://quewd.com/app/never-kept-Zz12Yy34.js';
    const calls: Array<[string, RequestCache | undefined]> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init?.cache]);
      if (init?.cache === 'only-if-cached') {
        if (url === absent) throw new TypeError('not cached');
        return url === broken
          ? respond('<!doctype html>', 'text/html; charset=utf-8')
          : respond('export{}', 'text/javascript; charset=utf-8');
      }
      return respond('export{}', 'text/javascript; charset=utf-8');
    }) as unknown as typeof fetch;

    expect(await repairBrokenAppFiles([broken, good, absent], fetchImpl)).toBe(
      1
    );
    expect(calls.filter(([, cache]) => cache === 'reload')).toEqual([
      [broken, 'reload'],
    ]);
  });

  it('does not count a file the server still answers with a page', async () => {
    const missing = 'https://quewd.com/app/gone-Ab12Cd34.js';
    const fetchImpl = vi.fn(async () =>
      respond('<!doctype html>', 'text/html; charset=utf-8')
    ) as unknown as typeof fetch;
    expect(await repairBrokenAppFiles([missing], fetchImpl)).toBe(0);
  });
});

describe('repairBeforeReload', () => {
  it('gives up after the limit when the network stalls, so the reload goes ahead', async () => {
    vi.useFakeTimers();
    const stalled = () => new Promise<number>(() => {});
    const done = vi.fn();
    const pending = repairBeforeReload(stalled).then(done);
    await vi.advanceTimersByTimeAsync(REPAIR_LIMIT_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(done).toHaveBeenCalledWith(0);
    vi.useRealTimers();
  });

  it('reports 0 when the repair fails, never a rejection', async () => {
    await expect(
      repairBeforeReload(async () => {
        throw new TypeError('Load failed');
      })
    ).resolves.toBe(0);
  });

  it('repairs a kept style sheet too', async () => {
    const css = 'https://quewd.com/app/assets/agents-view-Q8wLm2Zx.css';
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.cache === 'only-if-cached'
        ? respond('<!doctype html>', 'text/html')
        : respond('a{}', 'text/css; charset=utf-8')
    ) as unknown as typeof fetch;
    expect(await repairBrokenAppFiles([css], fetchImpl)).toBe(1);
  });
});
