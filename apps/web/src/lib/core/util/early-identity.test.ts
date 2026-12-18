import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const URL_PATH = '/auth/user/legacy_user_permissions';

describe('early identity', () => {
  let network: ReturnType<typeof vi.fn>;
  let early: Response;

  const setup = async (
    guard: { sessionIsFirst: boolean; login: boolean },
    overrides: { login?: boolean; at?: number } = {}
  ) => {
    vi.resetModules();
    network = vi.fn(async () => new Response('network'));
    vi.stubGlobal('fetch', network);
    window.fetch = network as never;
    early = new Response('early');
    window.__earlyIdentity = {
      url: URL_PATH,
      promise: Promise.resolve(early),
      login: overrides.login ?? true,
      at: overrides.at ?? Date.now(),
    };
    const mod = await import('./early-identity');
    mod.setEarlyIdentityGuard(() => guard);
    mod.installEarlyIdentity();
    return mod;
  };

  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    window.__earlyIdentity = undefined;
    vi.unstubAllGlobals();
  });

  it('gives the early answer once, then goes to the network', async () => {
    await setup({ sessionIsFirst: true, login: true });
    expect(await (await fetch(URL_PATH)).text()).toBe('early');
    expect(await (await fetch(URL_PATH)).text()).toBe('network');
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('never gives it to a different account session (sign-in or switch)', async () => {
    await setup({ sessionIsFirst: false, login: true });
    expect(await (await fetch(URL_PATH)).text()).toBe('network');
  });

  it('never gives it when the login flag changed', async () => {
    await setup({ sessionIsFirst: true, login: false });
    expect(await (await fetch(URL_PATH)).text()).toBe('network');
  });

  it('never gives an old answer', async () => {
    await setup(
      { sessionIsFirst: true, login: true },
      { at: Date.now() - 60_000 }
    );
    expect(await (await fetch(URL_PATH)).text()).toBe('network');
  });

  it('leaves a request that carries its own token to the network', async () => {
    await setup({ sessionIsFirst: true, login: true });
    const answer = await fetch(URL_PATH, {
      headers: { Authorization: 'Bearer x' },
    });
    expect(await answer.text()).toBe('network');
  });

  it('leaves other urls and methods alone and keeps the answer for the identity call', async () => {
    await setup({ sessionIsFirst: true, login: true });
    await fetch('/auth/user/language');
    await fetch(URL_PATH, { method: 'POST' });
    expect(network).toHaveBeenCalledTimes(2);
    expect(await (await fetch(URL_PATH)).text()).toBe('early');
  });

  it('falls back to the network when the early request failed', async () => {
    await setup({ sessionIsFirst: true, login: true });
    window.__earlyIdentity = {
      url: URL_PATH,
      promise: Promise.reject(new Error('offline')),
      login: true,
      at: Date.now(),
    };
    expect(await (await fetch(URL_PATH)).text()).toBe('network');
  });
});
