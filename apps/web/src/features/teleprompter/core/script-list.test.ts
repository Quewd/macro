import { expect, it } from 'vitest';
import {
  listScripts,
  type OrderScript,
  orderDate,
  type ScriptItem,
  withoutEnded,
  withText,
} from './script-list';
import { NO_DRAFTS } from './settings';

const order = (orderId: string, brief: string): OrderScript => ({
  orderId,
  title: 'Sample video',
  clientName: 'Sample Client',
  brief,
  status: 'in_progress',
  dueAt: null,
  createdAt: '2026-12-01T12:00:00Z',
});

const only = (orders: OrderScript[], drafts = NO_DRAFTS): ScriptItem =>
  listScripts(orders, drafts).orders[0];

it('keeps the server’s order and the client’s exact words', () => {
  const { orders } = listScripts(
    [order('b', ' As  typed '), order('a', '')],
    NO_DRAFTS
  );
  expect(orders.map((item) => [item.id, item.text])).toEqual([
    ['b', ' As  typed '],
    ['a', ''],
  ]);
});

it('edits a copy, and forgets the edit when it matches the brief again', () => {
  const edited = withText(NO_DRAFTS, only([order('a', 'Brief')]), 'Changed');
  expect(only([order('a', 'Brief')], edited)).toMatchObject({
    text: 'Changed',
    edited: true,
    order: { brief: 'Brief' },
  });
  expect(
    withText(edited, only([order('a', 'Brief')], edited), 'Brief')
  ).toEqual(NO_DRAFTS);
});

it('keeps no edit that only moves blank lines between blocks', () => {
  const brief = '# One\r\nHello.\r\n# Two\r\nBye.\n';
  const item = only([order('a', brief)]);
  expect(withText(NO_DRAFTS, item, '# One\nHello.\n\n# Two\nBye.')).toEqual(
    NO_DRAFTS
  );
  expect(
    withText(NO_DRAFTS, item, '# One\nHello there.\n\n# Two\nBye.')
  ).not.toEqual(NO_DRAFTS);
});

it('edits an own script in place', () => {
  const drafts = {
    own: [
      { id: '1', text: 'a' },
      { id: '2', text: 'b' },
    ],
    edits: {},
  };
  const next = withText(drafts, listScripts([], drafts).own[1], 'B');
  expect(next.own.map((script) => script.text)).toEqual(['a', 'B']);
});

it('dates an order by when it is due, else when it was ordered', () => {
  expect(orderDate(order('a', ''))).toEqual({
    due: false,
    date: '2026-12-01T12:00:00Z',
  });
  expect(
    orderDate({ ...order('a', ''), dueAt: '2026-12-09T12:00:00Z' })
  ).toEqual({
    due: true,
    date: '2026-12-09T12:00:00Z',
  });
});

it('forgets the edits of orders that are over, and only those', () => {
  const drafts = {
    own: [{ id: '1', text: 'Mine' }],
    edits: { filming: 'a', reviewing: 'b', over: 'c' },
  };
  expect(withoutEnded(drafts, new Set(['filming', 'reviewing']))).toEqual({
    own: drafts.own,
    edits: { filming: 'a', reviewing: 'b' },
  });
  const all = new Set(['filming', 'reviewing', 'over']);
  expect(withoutEnded(drafts, all)).toBe(drafts);
});
