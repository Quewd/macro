import { beforeEach, describe, expect, it } from 'vitest';
import { createTasksCardRingStorage } from './persistence';

const USER = 'macro|someone@example.invalid';

describe('createTasksCardRingStorage', () => {
  beforeEach(() => localStorage.clear());

  it('brings the chosen card back after a reload', () => {
    createTasksCardRingStorage({ userId: () => USER }).write({ key: 'task-2' });
    const reloaded = createTasksCardRingStorage({ userId: () => USER });
    expect(reloaded.restore({})).toEqual({ key: 'task-2' });
  });

  it('forgets the ring once it is cleared, as on a tab change', () => {
    const storage = createTasksCardRingStorage({ userId: () => USER });
    storage.write({ key: 'task-2' });
    storage.write({});
    expect(storage.restore({})).toBeUndefined();
  });

  it('keeps each Tasks scope and each user apart', () => {
    createTasksCardRingStorage({
      userId: () => USER,
      scopeKey: 'project-a',
    }).write({ key: 'task-9' });
    expect(
      createTasksCardRingStorage({ userId: () => USER }).restore({})
    ).toBeUndefined();
    expect(
      createTasksCardRingStorage({
        userId: () => 'macro|other@example.invalid',
        scopeKey: 'project-a',
      }).restore({})
    ).toBeUndefined();
  });

  it('ignores a damaged stored value', () => {
    const storage = createTasksCardRingStorage({ userId: () => USER });
    storage.write({ key: 'task-2' });
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) localStorage.setItem(key, '{not json');
    }
    expect(storage.restore({})).toBeUndefined();
  });
});
