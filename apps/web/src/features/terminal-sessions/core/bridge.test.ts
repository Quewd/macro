import { describe, expect, it } from 'vitest';
import {
  agentName,
  appendPage,
  createBridgeClient,
  EMPTY_MIRROR,
  hermesTitle,
  resumeCommand,
  sourceSegment,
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
  alive: true,
};

function page(
  items: TerminalPage['items'],
  nextOffset: number,
  files: string[] = []
): TerminalPage {
  return { session, items, files, nextOffset };
}

describe('bridge client', () => {
  it('asks with the signed-in Quewd token and reads the source segment', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createBridgeClient(
      async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(page([], 5)));
      },
      async () => 'quewd-token',
      'http://bridge'
    );
    await client.read('codex', 'x y', 7);
    expect(calls[0].url).toBe('http://bridge/sessions/codex/x%20y?after=7');
    expect(
      (calls[0].init.headers as Record<string, string>).authorization
    ).toBe('Bearer quewd-token');
  });

  it('signed out, it never calls the bridge', async () => {
    let called = false;
    const client = createBridgeClient(
      async () => {
        called = true;
        return new Response('{}');
      },
      async () => undefined,
      'http://bridge'
    );
    expect(await client.list()).toBeUndefined();
    expect(called).toBe(false);
  });

  it('sends a Hermes reply in one call, and reaches any Hermes tool', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createBridgeClient(
      async (url, init = {}) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ sent: true }));
      },
      async () => 't',
      'http://bridge'
    );
    expect(await client.hermesSend('k', 'hi')).toMatchObject({ kind: 'sent' });
    expect(calls[0].url).toBe('http://bridge/hermes/send');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      key: 'k',
      text: 'hi',
    });
  });

  it('shows nothing when the bridge is not running', async () => {
    const client = createBridgeClient(
      async () => {
        throw new TypeError('Couldn’t fetch');
      },
      async () => 't'
    );
    expect(await client.list()).toBeUndefined();
  });
});

describe('hermes send outcome', () => {
  const answering = (response: Response) =>
    createBridgeClient(
      async () => response,
      async () => 't',
      'http://bridge'
    );
  it('names the exact channel it went to', async () => {
    const client = answering(
      new Response(JSON.stringify({ target: 'photon:g1', chatType: 'group' }))
    );
    expect(await client.hermesSend('k', 'hi')).toEqual({
      kind: 'sent',
      target: 'photon:g1',
      chatType: 'group',
    });
  });
  it('a send with no answer is unknown, not failed', async () => {
    const client = answering(new Response('', { status: 504 }));
    expect(await client.hermesSend('k', 'hi')).toEqual({ kind: 'unknown' });
  });
});

describe('mirror', () => {
  it('a reset page replaces the mirror instead of appending', () => {
    const first = appendPage(
      EMPTY_MIRROR,
      page([{ kind: 'user', text: 'hi' }], 10),
      0
    );
    const reset = appendPage(
      first,
      { ...page([{ kind: 'user', text: 'hi' }], 10), reset: true },
      10
    );
    expect(reset.items).toHaveLength(1);
  });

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
    const older = {
      ...session,
      id: 'old',
      lastActivityMs: 1,
      alive: false,
      working: false,
    };
    expect(visibleSessions([older, session], 1).map((s) => s.id)).toEqual([
      'abc',
    ]);
  });

  it('never hides a session still open or working, past the limit', () => {
    const closed = (id: string, at: number) => ({
      ...session,
      id,
      lastActivityMs: at,
      working: false,
      alive: false,
    });
    const openInTerminal = { ...closed('open', 1), alive: true };
    const working = { ...closed('busy', 2), working: true };
    const shown = visibleSessions(
      [closed('a', 50), closed('b', 40), openInTerminal, working],
      1
    );
    expect(shown.map((s) => s.id)).toEqual(['a', 'busy', 'open']);
  });

  it('shows every session when the limit is lifted', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...session,
      id: `s${i}`,
      lastActivityMs: i,
      alive: false,
      working: false,
    }));
    expect(visibleSessions(many, Number.POSITIVE_INFINITY)).toHaveLength(30);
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

describe('resumeCommand', () => {
  it('reopens a Claude Code session in its own folder', () => {
    expect(resumeCommand(session)).toBe(
      "cd '/Users/me/app' && claude --resume abc"
    );
  });

  it('reopens a Codex session with codex resume', () => {
    expect(resumeCommand({ ...session, source: 'codex' })).toBe(
      "cd '/Users/me/app' && codex resume abc"
    );
  });

  it('quotes a folder that holds a quote or spaces', () => {
    expect(resumeCommand({ ...session, cwd: "/Users/me/Eric's App" })).toBe(
      "cd '/Users/me/Eric'\\''s App' && claude --resume abc"
    );
  });
});

describe('grok sessions', () => {
  const grok: TerminalSession = {
    ...session,
    source: 'grok',
    startedIn: 'grok-app',
  };

  it('reads from the grok route and is named Grok', () => {
    expect(sourceSegment('grok')).toBe('grok');
    expect(agentName(grok)).toBe('Grok');
  });

  it('has no Terminal command, since Grok resumes only in its own app', () => {
    expect(resumeCommand(grok)).toBeUndefined();
  });
});
