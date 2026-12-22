import { describe, expect, it } from 'vitest';
import { qThreadIsEmpty } from './q-thread-welcome';

const thread = { pending: false, loaded: true, turn: 'idle', messages: 0 };

describe('qThreadIsEmpty', () => {
  it('welcomes a loaded thread with no message', () => {
    expect(qThreadIsEmpty(thread)).toBe(true);
  });

  it('keeps the transcript once there is a message or a turn', () => {
    expect(qThreadIsEmpty({ ...thread, messages: 1 })).toBe(false);
    expect(qThreadIsEmpty({ ...thread, turn: 'starting' })).toBe(false);
  });

  it('never welcomes a thread still loading', () => {
    expect(qThreadIsEmpty({ ...thread, loaded: false })).toBe(false);
    expect(qThreadIsEmpty({ ...thread, pending: true })).toBe(false);
  });
});
