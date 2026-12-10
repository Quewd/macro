import { describe, expect, it } from 'vitest';
import {
  appendPage,
  BRIDGE_HEADER,
  createBridgeClient,
  EMPTY_MIRROR,
  hermesTitle,
  type TerminalPage,
  type TerminalSession,
  visibleSessions,
} from './bridge';

const session: TerminalSession = {
  source: 'claudeCode',
  id: 'abc',
  title: 'Fix login',
  project: 'app',
  cwd: '/Users/me/app',
  startedIn: 'terminal',
  lastActivityMs: 10,
  working: true,
};

function page(
  items: TerminalPage['items'],
  nextOffset: number,
  files: string[] = []
): TerminalPage {
  return { session, items, files, nextOffset };
}

describe('bridge client', () => {
  it('asks with the bridge header and reads the source segment', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createBridgeClient(async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(page([], 5)));
    }, 'http://bridge');
    await client.read('codex', 'x y', 7);
    expect(calls[0].url).toBe('http://bridge/sessions/codex/x%20y?after=7');
    expect(
      (calls[0].init.headers as Record<string, string>)[BRIDGE_HEADER]
    ).toBe('1');
  });

  it('drafting a Hermes message only drafts; sending names that draft', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createBridgeClient(async (url, init = {}) => {
      calls.push({ url, init });
      const body = url.endsWith('/send')
        ? { sent: true }
        : { id: 'd1', to: 'Sam', platform: 'photon', text: 'hi' };
      return new Response(JSON.stringify(body));
    }, 'http://bridge');
    const draft = await client.hermesDraft('k', 'hi');
    expect(draft?.id).toBe('d1');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://bridge/hermes/drafts');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      key: 'k',
      text: 'hi',
    });
    expect(await client.hermesSend('d1')).toBe(true);
    expect(calls[1].url).toBe('http://bridge/hermes/drafts/d1/send');
    expect(calls[1].init.method).toBe('POST');
  });

  it('shows nothing when the bridge is not running', async () => {
    const client = createBridgeClient(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await client.list()).toBeUndefined();
  });
});

describe('mirror', () => {
  it('appends pages in order and keeps files unique', () => {
    const first = appendPage(
      EMPTY_MIRROR,
      page([{ kind: 'user', text: 'hi' }], 10, ['/a']),
      0
    );
    const second = appendPage(
      first,
      page([{ kind: 'assistant', text: 'yo' }], 20, ['/a', '/b']),
      10
    );
    expect(second.items.map((i) => i.kind)).toEqual(['user', 'assistant']);
    expect(second.files).toEqual(['/a', '/b']);
    expect(second.offset).toBe(20);
  });

  it('drops a page that answers an older offset, so nothing doubles', () => {
    const first = appendPage(
      EMPTY_MIRROR,
      page([{ kind: 'user', text: 'hi' }], 10),
      0
    );
    const stale = appendPage(
      first,
      page([{ kind: 'user', text: 'hi' }], 10),
      0
    );
    expect(stale.items).toHaveLength(1);
    const late = appendPage(
      first,
      page([{ kind: 'assistant', text: 'x' }], 30),
      20
    );
    expect(late).toBe(first);
  });

  it('lists the most recent sessions first', () => {
    const older = { ...session, id: 'old', lastActivityMs: 1 };
    expect(visibleSessions([older, session], 1).map((s) => s.id)).toEqual([
      'abc',
    ]);
  });
});

describe('hermesTitle', () => {
  it('names a nameless chat for where it happens', () => {
    expect(hermesTitle({ key: 'k', platform: 'tui', name: 'tui' })).toBe(
      'Hermes on this Mac'
    );
    expect(hermesTitle({ key: 'k', platform: 'photon', name: '+1555' })).toBe(
      '+1555'
    );
  });
});
