import { describe, expect, it, vi } from 'vitest';
import {
  fetchSignInProviders,
  NO_SIGN_IN_PROVIDERS,
  offeredSignInProviders,
} from './sign-in-providers';

const json = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('fetchSignInProviders', () => {
  it('reads which providers the auth service has set up', async () => {
    const fetchFn = json({ google: true, microsoft: false });
    await expect(
      fetchSignInProviders('https://auth.example', fetchFn)
    ).resolves.toEqual({ google: true, microsoft: false, apple: false });
    expect(fetchFn).toHaveBeenCalledWith(
      'https://auth.example/login/sso/providers'
    );
  });

  it('reads Apple when the auth service reports it, and treats a missing key as off', async () => {
    await expect(
      fetchSignInProviders(
        'https://auth.example',
        json({ google: false, microsoft: false, apple: true })
      )
    ).resolves.toEqual({ google: false, microsoft: false, apple: true });
  });

  it('offers no provider when the answer is missing or malformed', async () => {
    await expect(
      fetchSignInProviders('https://auth.example', json({}, 404))
    ).resolves.toEqual(NO_SIGN_IN_PROVIDERS);
    await expect(
      fetchSignInProviders('https://auth.example', json({ google: 'yes' }))
    ).resolves.toEqual(NO_SIGN_IN_PROVIDERS);
    await expect(
      fetchSignInProviders(
        'https://auth.example',
        vi.fn(async () => {
          throw new Error('offline');
        })
      )
    ).resolves.toEqual(NO_SIGN_IN_PROVIDERS);
  });
});

describe('offeredSignInProviders', () => {
  it('follows the auth service on a public host', () => {
    expect(
      offeredSignInProviders(
        { google: false, microsoft: false, apple: false },
        'v2.quewd.com'
      )
    ).toEqual({ google: false, microsoft: false, apple: false });
    expect(
      offeredSignInProviders(
        { google: true, microsoft: true, apple: true },
        'v2.quewd.com'
      )
    ).toEqual({ google: true, microsoft: true, apple: true });
  });

  it("keeps both on the stack's own machine, where its emulators answer", () => {
    for (const host of ['localhost', '127.0.0.1', 'app.localhost'])
      expect(offeredSignInProviders(NO_SIGN_IN_PROVIDERS, host)).toEqual({
        google: true,
        microsoft: true,
        apple: false,
      });
  });

  it('follows the auth service inside the desktop and phone apps', () => {
    expect(
      offeredSignInProviders(NO_SIGN_IN_PROVIDERS, 'localhost', true)
    ).toEqual(NO_SIGN_IN_PROVIDERS);
    expect(
      offeredSignInProviders(NO_SIGN_IN_PROVIDERS, 'tauri.localhost', true)
    ).toEqual(NO_SIGN_IN_PROVIDERS);
  });
});
