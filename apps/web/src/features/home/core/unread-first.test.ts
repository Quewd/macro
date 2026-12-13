import { describe, expect, it } from 'vitest';
import { unreadFirst } from './unread-first';

describe('unreadFirst', () => {
  it('lifts unread items, newest first, and keeps the rest in order', () => {
    const items = [
      { id: 'a', at: 5, unread: false },
      { id: 'b', at: 1, unread: true },
      { id: 'c', at: 4, unread: false },
      { id: 'd', at: 3, unread: true },
    ];
    expect(
      unreadFirst(
        items,
        (item) => item.unread,
        (item) => item.at
      ).map((item) => item.id)
    ).toEqual(['d', 'b', 'a', 'c']);
  });
});
