import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureQThread, isQThread, qThreadId } from './q-thread';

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
