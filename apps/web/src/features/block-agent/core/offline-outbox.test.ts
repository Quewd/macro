import { describe, expect, it } from 'vitest';
import { createOfflineOutbox, wentOffline } from './offline-outbox';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      void data.set(key, value);
    },
    removeItem: (key: string) => {
      void data.delete(key);
    },
  };
}

describe('messages written while the cloud is unreachable', () => {
  it('are kept across a restart and sent in order once it is back', async () => {
    const store = memoryStore();
    const first = createOfflineOutbox(store, 'session-1');
    first.hold('one');
    first.hold('two');

    const reopened = createOfflineOutbox(store, 'session-1');
    expect(reopened.held().map((m) => m.prompt)).toEqual(['one', 'two']);
    expect(createOfflineOutbox(store, 'session-2').held()).toEqual([]);

    const sent: string[] = [];
    await reopened.flush(async (prompt) => {
      sent.push(prompt);
      return 'sent';
    });
    expect(sent).toEqual(['one', 'two']);
    expect(createOfflineOutbox(store, 'session-1').held()).toEqual([]);
  });

  it('stop at the first one still unreachable and keep the rest, in order', async () => {
    const outbox = createOfflineOutbox(memoryStore(), 's');
    outbox.hold('one');
    outbox.hold('two');
    outbox.hold('three');
    const sent: string[] = [];
    await outbox.flush(async (prompt) => {
      if (prompt === 'two') return 'unreachable';
      sent.push(prompt);
      return 'sent';
    });
    expect(sent).toEqual(['one']);
    expect(outbox.held().map((m) => m.prompt)).toEqual(['two', 'three']);
  });

  it('a message the service refuses is dropped, not resent forever', async () => {
    const outbox = createOfflineOutbox(memoryStore(), 's');
    outbox.hold('refused');
    outbox.hold('next');
    const sent: string[] = [];
    await outbox.flush(async (prompt) => {
      sent.push(prompt);
      return prompt === 'refused' ? 'refused' : 'sent';
    });
    expect(sent).toEqual(['refused', 'next']);
    expect(outbox.held()).toEqual([]);
  });

  it('can be taken back before it goes, and one flush runs at a time', async () => {
    const outbox = createOfflineOutbox(memoryStore(), 's');
    const a = outbox.hold('a');
    outbox.hold('b');
    outbox.remove(a.id);
    let calls = 0;
    let release: () => void = () => {};
    const slow = outbox.flush(
      () =>
        new Promise((resolve) => {
          calls += 1;
          release = () => resolve('sent');
        })
    );
    await outbox.flush(async () => 'sent');
    release();
    await slow;
    expect(calls).toBe(1);
    expect(outbox.held()).toEqual([]);
  });

  it('only a network failure counts as unreachable', () => {
    expect(wentOffline([{ code: 'NETWORK_ERROR' }])).toBe(true);
    expect(wentOffline([{ code: 'SERVER_ERROR' }])).toBe(false);
    expect(wentOffline([])).toBe(false);
  });
});
