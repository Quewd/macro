import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Desktop mode: the native shell has no web origin of its own.
const platform = vi.hoisted(() => ({ tauri: true }));
vi.mock('./platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./platform')>()),
  isTauri: () => platform.tauri,
}));

// Each case re-imports a large module graph; the first, cold import is slow.
vi.setConfig({ testTimeout: 30_000 });

const SITE = 'https://quewd.com';
const NO_OLD_BRAND = /macro/i;

/** Fresh module graph per case: DOCS_BASE and friends read the origin at import. */
async function load() {
  vi.resetModules();
  return {
    origin: await import('@core/util/webOrigin'),
    docs: await import('@app/constants/docs-links'),
    paywall: await import('@core/constant/PaywallState'),
    booking: await import('@app/features/scheduling/booking-link'),
    teamInvite: await import('@app/features/settings/TeamInviteLinkSection'),
    call: await import('@app/features/channel/Call/call-link'),
    url: await import('@core/util/url'),
    appUrl: await import('@core/util/quewdAppUrl'),
  };
}

beforeEach(() => {
  platform.tauri = true;
  vi.stubEnv('VITE_QUEWD_WEB_ORIGIN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('desktop app links use the Quewd site origin', () => {
  it('defaults to quewd.com when VITE_QUEWD_WEB_ORIGIN is unset', async () => {
    const { origin } = await load();
    expect(origin.getWebOrigin()).toBe(SITE);
  });

  it('uses VITE_QUEWD_WEB_ORIGIN when set', async () => {
    vi.stubEnv('VITE_QUEWD_WEB_ORIGIN', 'https://staging.quewd.com');
    const { origin } = await load();
    expect(origin.getWebOrigin()).toBe('https://staging.quewd.com');
  });

  it('docs links', async () => {
    const { docs } = await load();
    expect(docs.DOCS_BASE).toBe(`${SITE}/docs`);
    for (const link of Object.values(docs.LIST_VIEW_DOCS_URL)) {
      expect(link).toMatch(/^https:\/\/quewd\.com\/docs\//);
    }
    for (const link of [
      docs.EMAIL_SEARCH_DOCS_URL,
      docs.SEARCH_OPERATORS_DOCS_URL,
      docs.PROJECTS_DOCS_URL,
    ]) {
      expect(link).toMatch(/^https:\/\/quewd\.com\/docs\//);
    }
  });

  it('paywall learn-more links', async () => {
    const { paywall } = await load();
    const links = Object.values(paywall.PaywallMessages)
      .map((m) => m.learnMoreUrl)
      .filter(Boolean);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toMatch(/^https:\/\/quewd\.com\/docs\//);
    }
  });

  it('booking links', async () => {
    const { booking } = await load();
    expect(booking.schedulingLink({ id: 'p1' }, 'intro')).toBe(
      `${SITE}/app/book/p1/intro`
    );
  });

  it('team invite links', async () => {
    const { teamInvite } = await load();
    expect(teamInvite.teamInviteLinkUrl('tok')).toBe(
      `${SITE}/app/team-invite?link=tok`
    );
  });

  it('call links', async () => {
    const { call } = await load();
    expect(call.getMeetingUrl('abc')).toBe(`${SITE}/app/meet/join/abc`);
    expect(call.getMeetingShareToken(`${SITE}/app/meet/join/abc`)).toBe('abc');
  });

  it('share links to an item', async () => {
    const { url } = await load();
    const link = url.buildSimpleEntityUrl({ type: 'document', id: 'd1' });
    expect(link.startsWith(`${SITE}/app/`)).toBe(true);
    expect(link).not.toMatch(NO_OLD_BRAND);
  });

  it('still opens its own quewd.com links in the app', async () => {
    const { appUrl } = await load();
    expect(appUrl.parseInternalAppLink(`${SITE}/app/channel/c1`)).toMatchObject(
      { path: expect.stringContaining('/channel/c1') }
    );
  });

  it('keeps the legacy origin only for allow-listed returns (phase C)', async () => {
    const { origin } = await load();
    expect(origin.getLegacyAppOrigin()).toBe('https://macro.com');
  });
});

describe('browser keeps same-origin behaviour', () => {
  it('uses the page origin; docs stay on quewd.com', async () => {
    platform.tauri = false;
    const { origin, docs } = await load();
    expect(origin.getWebOrigin()).toBe(window.location.origin);
    expect(origin.getLegacyAppOrigin()).toBe(window.location.origin);
    expect(docs.DOCS_BASE).toBe(`${SITE}/docs`);
  });
});
