import { err } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  getQThread: vi.fn(),
  setQThread: vi.fn(),
}));
vi.mock('@service-agent-harness/client', () => ({
  agentHarnessServiceClient: harness,
}));

import {
  ensureQThread,
  isQThread,
  openQThread,
  qThreadId,
  resetQThreadSync,
} from './q-thread';

afterEach(() => localStorage.clear());

describe('Q’s thread', () => {
  it('is created once per person and reopened after that', () => {
    const create = vi.fn(() => 'session-1');
    expect(qThreadId('user-a')).toBeUndefined();
    expect(ensureQThread('user-a', create)).toBe('session-1');
    expect(ensureQThread('user-a', () => 'session-2')).toBe('session-1');
    expect(create).toHaveBeenCalledOnce();
    expect(isQThread('user-a', 'session-1')).toBe(true);
    expect(isQThread('user-a', 'session-2')).toBe(false);
  });

  it('belongs to one person', () => {
    ensureQThread('user-b', () => 'session-b');
    expect(isQThread('user-c', 'session-b')).toBe(false);
    expect(ensureQThread('user-c', () => 'session-c')).toBe('session-c');
  });
});

describe('Q’s thread across devices', () => {
  afterEach(() => resetQThreadSync());

  function serverWith(saved?: string) {
    let stored = saved;
    return {
      read: vi.fn(async () => stored),
      save: vi.fn(async (sessionId: string) => {
        stored = sessionId;
      }),
    };
  }

  it('opens the thread the server keeps, not a new one', async () => {
    const server = serverWith('session-from-phone');
    const create = vi.fn(() => 'session-new');
    await expect(openQThread('user-d', create, server)).resolves.toBe(
      'session-from-phone'
    );
    expect(create).not.toHaveBeenCalled();
    expect(isQThread('user-d', 'session-from-phone')).toBe(true);
  });

  it('starts one thread, saves it, and a second device opens the same one', async () => {
    const server = serverWith();
    const first = await openQThread('user-e', () => 'session-e', server);
    expect(first).toBe('session-e');
    expect(server.save).toHaveBeenCalledWith('session-e');

    // A second device: its own storage, the same server.
    localStorage.clear();
    resetQThreadSync();
    const create = vi.fn(() => 'session-other');
    await expect(openQThread('user-e', create, server)).resolves.toBe(
      'session-e'
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('saves a thread this browser already had, so other devices find it', async () => {
    const server = serverWith();
    ensureQThread('user-f', () => 'session-local');
    await expect(openQThread('user-f', () => 'unused', server)).resolves.toBe(
      'session-local'
    );
    expect(server.save).toHaveBeenCalledWith('session-local');
  });

  it('falls back to this browser when the server cannot be reached', async () => {
    const server = {
      read: vi.fn(async () => {
        throw new Error('offline');
      }),
      save: vi.fn(async () => {}),
    };
    ensureQThread('user-g', () => 'session-g');
    await expect(openQThread('user-g', () => 'unused', server)).resolves.toBe(
      'session-g'
    );
  });
});

describe('Q’s thread on a backend without the Q thread route', () => {
  afterEach(() => resetQThreadSync());

  for (const [name, failure] of [
    [
      'answers 404',
      () => Promise.resolve(err({ code: 'NOT_FOUND', status: 404 })),
    ],
    [
      'cannot be reached',
      () => Promise.reject(new TypeError('Failed to fetch')),
    ],
  ] as const) {
    it(`keeps this browser’s one thread when the server ${name}`, async () => {
      harness.getQThread.mockImplementation(failure);
      harness.setQThread.mockImplementation(failure);
      const user = `user-${name}`;
      const create = vi.fn(() => 'session-browser');

      await expect(openQThread(user, create)).resolves.toBe('session-browser');
      resetQThreadSync();
      await expect(openQThread(user, create)).resolves.toBe('session-browser');
      expect(create).toHaveBeenCalledOnce();
      expect(qThreadId(user)).toBe('session-browser');
    });
  }
});
