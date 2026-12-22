import {
  TASK_WAITING_ON_REQUIREMENTS,
  taskClock,
} from '@app/features/tasks-view/core/task-card-face';
import { describe, expect, it } from 'vitest';
import {
  autoCompleteCaption,
  confirmPollMs,
  countWords,
  deliveryVersions,
  extensionDueAt,
  formatMoney,
  isOpen,
  orderErrorKey,
  orderStage,
  ordersByTask,
  orderTaskClock,
  paypalReturn,
  revisionRounds,
  sortOrders,
  stageTrack,
} from './orders-model';

describe('formatMoney', () => {
  it('drops zero cents', () => {
    expect(formatMoney(40_000, 'USD', 'en-US')).toBe('$400');
    expect(formatMoney(1_250, 'USD', 'en-US')).toBe('$12.50');
  });
});

describe('countWords', () => {
  it('counts whitespace-separated words', () => {
    expect(countWords('  one two\nthree ')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

describe('sortOrders', () => {
  it('puts open orders first, newest first', () => {
    const sorted = sortOrders([
      { status: 'complete' as const, createdAt: '2026-12-10' },
      { status: 'in_progress' as const, createdAt: '2026-12-01' },
      { status: 'delivered' as const, createdAt: '2026-12-05' },
    ]);
    expect(sorted.map((order) => order.createdAt)).toEqual([
      '2026-12-05',
      '2026-12-01',
      '2026-12-10',
    ]);
  });
});

describe('paypalReturn', () => {
  it('reads only return and cancel', () => {
    expect(paypalReturn('?paypal=return&token=X')).toBe('return');
    expect(paypalReturn('?paypal=cancel')).toBe('cancel');
    expect(paypalReturn('?paypal=other')).toBeNull();
    expect(paypalReturn('')).toBeNull();
  });
});

describe('orderErrorKey', () => {
  it('names why an order request failed', () => {
    expect(orderErrorKey({ code: 'CONFLICT', message: 'x' })).toBe(
      'error_changed'
    );
    expect(orderErrorKey([{ code: 'NOT_FOUND', message: 'x' }])).toBe(
      'error_notFound'
    );
    expect(
      orderErrorKey({ code: 'HTTP_ERROR', message: 'HTTP error! status: 400' })
    ).toBe('error_invalid');
    expect(
      orderErrorKey({ code: 'HTTP_ERROR', message: 'HTTP error! status: 502' })
    ).toBe('error_paypal');
    expect(orderErrorKey(new Error('offline'))).toBe('actionFailed');
    expect(orderErrorKey(undefined)).toBe('actionFailed');
  });
});

describe('confirmPollMs', () => {
  it('rereads only an unpaid order the buyer just paid for', () => {
    expect(confirmPollMs('awaiting_payment', true)).toBe(3_000);
    expect(confirmPollMs('awaiting_payment', false)).toBe(false);
    expect(confirmPollMs('in_progress', true)).toBe(false);
    expect(confirmPollMs(undefined, true)).toBe(false);
  });
});

describe('isOpen', () => {
  it('treats refunded like the other final statuses', () => {
    expect(isOpen('refunded')).toBe(false);
    expect(isOpen('in_progress')).toBe(true);
  });
});

describe('card clock from the order (merged with the card contract)', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const face = (awaiting: boolean | undefined) =>
    taskClock({
      status: 'not_started',
      deadline: null,
      now,
      awaitingRequirements: awaiting,
    });
  it('an order missing its brief shows the note; a plain undated task shows nothing', () => {
    const order = orderTaskClock({
      status: 'awaiting_requirements',
      dueAt: null,
    });
    expect(face(order.awaitingRequirements)).toEqual({
      state: 'waiting',
      text: TASK_WAITING_ON_REQUIREMENTS,
      tone: 'muted',
    });
    expect(face(undefined).state).toBe('none');
    expect(
      face(
        orderTaskClock({ status: 'awaiting_payment', dueAt: null })
          .awaitingRequirements
      ).state
    ).toBe('none');
  });
});

describe('order lifecycle on tasks', () => {
  it('waits on requirements with no clock until the buyer sends them', () => {
    // Must not break: a paid order without requirements never shows a clock,
    // even if a stale due date came along.
    expect(
      orderTaskClock({
        status: 'awaiting_requirements',
        dueAt: '2026-12-24T12:00:00Z',
      })
    ).toEqual({
      status: 'not_started',
      deadline: null,
      awaitingRequirements: true,
    });
    expect(
      orderTaskClock({ status: 'in_progress', dueAt: '2026-12-24T12:00:00Z' })
    ).toEqual({
      status: 'in_progress',
      deadline: Date.parse('2026-12-24T12:00:00Z'),
      awaitingRequirements: false,
    });
    // An unpaid order is not waiting on a brief.
    expect(
      orderTaskClock({ status: 'awaiting_payment', dueAt: null })
        .awaitingRequirements
    ).toBe(false);
    expect(
      orderTaskClock({ status: 'delivered', dueAt: '2026-12-24T12:00:00Z' })
        .status
    ).toBe('in_review');
    expect(orderTaskClock({ status: 'complete', dueAt: null }).status).toBe(
      'completed'
    );
    expect(orderTaskClock({ status: 'refunded', dueAt: null }).status).toBe(
      'canceled'
    );
  });

  it('marks stages done, current and ahead', () => {
    expect(stageTrack('awaiting_requirements').map((s) => s.state)).toEqual([
      'current',
      'ahead',
      'ahead',
      'ahead',
      'ahead',
    ]);
    expect(stageTrack('delivered').map((s) => s.state)).toEqual([
      'done',
      'done',
      'current',
      'ahead',
      'ahead',
    ]);
    expect(stageTrack('complete').every((s) => s.state === 'done')).toBe(true);
    expect(orderStage('awaiting_payment')).toBeNull();
    expect(stageTrack('canceled').every((s) => s.state === 'ahead')).toBe(true);
  });

  it('counts revision rounds against the cap', () => {
    expect(revisionRounds({ revisionsUsed: 1, revisionsAllowed: 2 })).toEqual({
      used: 1,
      allowed: 2,
      left: 1,
      capped: false,
      unlimited: false,
    });
    expect(
      revisionRounds({ revisionsUsed: 2, revisionsAllowed: 2 }).capped
    ).toBe(true);
    expect(revisionRounds({ revisionsUsed: 0, revisionsAllowed: 0 })).toEqual({
      used: 0,
      allowed: 0,
      left: 0,
      capped: true,
      unlimited: false,
    });
    // No count on the package: never capped (legacy rule O7).
    const open = revisionRounds({ revisionsUsed: 9, revisionsAllowed: -1 });
    expect(open.unlimited).toBe(true);
    expect(open.capped).toBe(false);
    expect(open.used).toBe(9);
  });

  it('lists deliveries as versions, newest first', () => {
    const versions = deliveryVersions([
      { sequence: 1 },
      { sequence: 3 },
      { sequence: 2 },
    ]);
    expect(versions.map((v) => [v.version, v.latest])).toEqual([
      [3, true],
      [2, false],
      [1, false],
    ]);
    expect(deliveryVersions([])).toEqual([]);
  });

  it('finds the order a task carries', () => {
    const byTask = ordersByTask([
      { id: 'a', taskId: 'task-1' },
      { id: 'b', taskId: null },
    ]);
    expect(byTask.get('task-1')?.id).toBe('a');
    expect(byTask.size).toBe(1);
  });
});

describe('autoCompleteCaption (legacy card caption)', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const at = (seconds: number) => ({
    status: 'delivered' as const,
    reviewDueAt: new Date(now + seconds * 1000).toISOString(),
  });
  it('shows the two largest units with a minus, then 0s', () => {
    expect(autoCompleteCaption(at(86_400 + 4 * 3600 + 59), now)).toBe('-1d 4h');
    expect(autoCompleteCaption(at(3 * 3600 + 12 * 60), now)).toBe('-3h 12m');
    expect(autoCompleteCaption(at(12 * 60), now)).toBe('-12m');
    expect(autoCompleteCaption(at(45), now)).toBe('-45s');
    expect(autoCompleteCaption(at(-10), now)).toBe('0s');
    expect(
      autoCompleteCaption({ status: 'delivered', reviewDueAt: null }, now)
    ).toBeNull();
    expect(
      autoCompleteCaption(
        { status: 'complete', reviewDueAt: at(60).reviewDueAt },
        now
      )
    ).toBeNull();
  });
});

describe('extensionDueAt', () => {
  it('keeps the due time of day and only moves later', () => {
    const due = new Date(2026, 11, 23, 21, 2).toISOString();
    const later = extensionDueAt(due, '2026-12-25');
    expect(later && new Date(later).getDate()).toBe(25);
    expect(later && new Date(later).getHours()).toBe(21);
    expect(extensionDueAt(due, '2026-12-23')).toBeNull();
    expect(extensionDueAt(due, '2026-12-20')).toBeNull();
    expect(extensionDueAt(null, '2026-12-25')).toBeNull();
    expect(extensionDueAt(due, '')).toBeNull();
  });
});
