import { describe, expect, it } from 'vitest';
import { agentName, resumeCommand, type TerminalSession } from './bridge';
import {
  type CloudSession,
  createCacheWriter,
  createCloudSender,
  fromCloud,
  pickSessions,
  pushDue,
  readCache,
  toCloud,
  writeCache,
} from './cloud';

const mac: TerminalSession = {
  source: 'codex',
  id: '01a25baf-8e4e-72d0-8684-614cba217115',
  title: 'Blue header',
  project: 'site',
  cwd: '/w/site',
  startedIn: 'terminal',
  lastActivityMs: Date.UTC(2026, 11, 11, 10),
  working: true,
  alive: true,
};

const cloudRow: CloudSession = {
  computer: 'Mac 3f9a',
  source: 'grok',
  id: '76370934-d6e9-4df1-b579-be673f68449f',
  title: 'Swarm',
  project: 'q',
  cwd: '/w/q',
  startedIn: 'grok-app',
  lastActivityAt: '2026-12-11T09:00:00Z',
};

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      void data.set(key, value);
    },
  };
}

describe('cloud session list', () => {
  it('sends the listing only, never live state, and reads it back as not open here', () => {
    const [sent] = toCloud([mac]);
    expect(sent).toEqual({
      source: 'codex',
      id: mac.id,
      title: 'Blue header',
      project: 'site',
      cwd: '/w/site',
      startedIn: 'terminal',
      lastActivityAt: '2026-12-11T10:00:00.000Z',
    });
    const [back] = fromCloud([cloudRow]);
    expect(back).toMatchObject({
      source: 'grok',
      title: 'Swarm',
      computer: 'Mac 3f9a',
      alive: false,
      working: false,
      lastActivityMs: Date.UTC(2026, 11, 11, 9),
    });
  });

  it('uses this Mac first, then the cloud, then the last copy saved here', () => {
    const cached = [{ ...mac, title: 'cached' }];
    expect(pickSessions([mac], [], cached)).toEqual({
      sessions: [mac],
      from: 'mac',
    });
    expect(pickSessions(undefined, fromCloud([cloudRow]), cached)?.from).toBe(
      'cloud'
    );
    expect(pickSessions(undefined, undefined, cached)).toEqual({
      sessions: cached,
      from: 'saved',
    });
    expect(pickSessions(undefined, undefined, [])).toBeUndefined();
  });

  it('keeps a copy across restarts and ignores a damaged one', () => {
    const store = memoryStore();
    writeCache(store, [mac]);
    expect(readCache(store)).toEqual([mac]);
    store.setItem('quewd.terminalSessions.saved', '{nope');
    expect(readCache(store)).toEqual([]);
  });

  it('sends a changed list at most every 30 s and an unchanged one every few minutes', () => {
    expect(pushDue({ sent: undefined, at: 0 }, 'a', 1000)).toBe(true);
    expect(pushDue({ sent: 'a', at: 1000 }, 'a', 60_000)).toBe(false);
    expect(pushDue({ sent: 'a', at: 1000 }, 'b', 6000)).toBe(false);
    expect(pushDue({ sent: 'a', at: 1000 }, 'b', 31_000)).toBe(true);
    expect(pushDue({ sent: 'a', at: 0 }, 'a', 5 * 60_000)).toBe(true);
  });
});

describe('sending the list', () => {
  it('sends one list at a time and waits after a failure before trying again', async () => {
    let now = 0;
    const calls: string[] = [];
    let release: (ok: boolean) => void = () => {};
    const send = createCloudSender(
      (sessions) =>
        new Promise<boolean>((resolve) => {
          calls.push(sessions[0]?.title ?? '');
          release = resolve;
        }),
      () => now
    );
    const first = send([mac]);
    await send([{ ...mac, title: 'while busy' }]);
    expect(calls).toEqual(['Blue header']);
    release(false);
    await first;

    now = 5000;
    await send([{ ...mac, title: 'right after failing' }]);
    expect(calls).toHaveLength(1);

    now = 31_000;
    const retry = send([mac]);
    release(true);
    await retry;
    expect(calls).toHaveLength(2);
  });

  it('saves the offline copy only when the list changed', () => {
    const writes: string[] = [];
    const store = {
      getItem: () => null,
      setItem: (_key: string, value: string) => {
        void writes.push(value);
      },
    };
    const save = createCacheWriter(store);
    save([mac]);
    save([mac]);
    save([{ ...mac, title: 'renamed' }]);
    expect(writes).toHaveLength(2);
  });
});

describe('chats imported from ChatGPT, claude.ai and grok.com', () => {
  it('are named for their assistant and go to the cloud list too', () => {
    const imported: TerminalSession = {
      ...mac,
      source: 'chatGpt',
      startedIn: 'chatgpt',
      cwd: '',
      project: 'ChatGPT',
    };
    expect(agentName(imported)).toBe('ChatGPT');
    expect(agentName({ ...imported, source: 'claudeAi' })).toBe('Claude');
    expect(agentName({ ...imported, source: 'grokChat' })).toBe('Grok');
    expect(resumeCommand(imported)).toBeUndefined();
    expect(toCloud([mac, imported]).map((s) => s.source)).toEqual([
      'codex',
      'chatGpt',
    ]);
  });
});
