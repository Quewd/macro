import { describe, expect, it } from 'vitest';
import {
  countdownParts,
  entryActor,
  headerDate,
  orderTimeline,
  railTones,
} from './order-timeline';
import type { OrderDetail } from './orders-model';

const order = (patch: Partial<OrderDetail> = {}): OrderDetail => ({
  id: 'o1',
  storeSlug: 's',
  listingSlug: 'l',
  title: 'Explainer video',
  packageKey: 'basic',
  packageTitle: 'Basic',
  words: null,
  amountCents: 15000,
  currency: 'USD',
  buyerName: 'Ada Buyer',
  sellerName: 'Sam Seller',
  brief: '',
  status: 'awaiting_requirements',
  deliveryDays: 3,
  revisionsAllowed: 2,
  revisionsUsed: 0,
  dueAt: null,
  paidAt: '2026-12-01T10:00:00Z',
  requirementsSubmittedAt: null,
  taskId: null,
  createdAt: '2026-12-01T09:59:00Z',
  role: 'seller',
  actions: [],
  messages: [],
  deliveries: [],
  revisions: [],
  ...patch,
});

describe('orderTimeline', () => {
  it('puts lifecycle steps, deliveries, revisions and messages on one rail in time order', () => {
    const kinds = orderTimeline(
      order({
        status: 'in_revision',
        requirementsRemindedAt: '2026-12-02T10:00:00Z',
        requirementsSubmittedAt: '2026-12-02T12:00:00Z',
        deliveries: [
          {
            id: 'd2',
            sequence: 2,
            message: '',
            files: [],
            createdAt: '2026-12-05T10:00:00Z',
          },
          {
            id: 'd1',
            sequence: 1,
            message: '',
            files: [],
            createdAt: '2026-12-03T10:00:00Z',
          },
        ],
        revisions: [
          { id: 'r1', note: 'Shorter', createdAt: '2026-12-04T10:00:00Z' },
        ],
        messages: [
          {
            id: 'm1',
            authorRole: 'seller',
            authorName: 'Sam',
            body: 'Please send it',
            createdAt: '2026-12-02T10:00:00Z',
          },
          {
            id: 'm2',
            authorRole: 'system',
            authorName: '',
            body: 'Started',
            createdAt: '2026-12-02T12:00:01Z',
          },
        ],
      })
    ).map((entry) => entry.kind);
    expect(kinds).toEqual([
      'created',
      'paid',
      'reminder',
      'message',
      'brief',
      'notice',
      'delivered',
      'revision',
      'delivered',
    ]);
  });

  it('numbers deliveries as versions and marks the latest', () => {
    const delivered = orderTimeline(
      order({
        deliveries: [
          {
            id: 'd2',
            sequence: 2,
            message: '',
            files: [],
            createdAt: '2026-12-05T10:00:00Z',
          },
          {
            id: 'd1',
            sequence: 1,
            message: '',
            files: [],
            createdAt: '2026-12-03T10:00:00Z',
          },
        ],
      })
    ).filter((entry) => entry.kind === 'delivered');
    expect(
      delivered.map(
        (entry) => entry.kind === 'delivered' && [entry.version, entry.latest]
      )
    ).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('shows a skipped brief instead of a submitted one, and closes the feed on a terminal state', () => {
    const kinds = orderTimeline(
      order({
        status: 'complete',
        requirementsSkippedAt: '2026-12-02T10:00:00Z',
        requirementsSubmittedAt: '2026-12-02T10:00:00Z',
      })
    ).map((entry) => entry.kind);
    expect(kinds).toEqual(['created', 'paid', 'skipped', 'completed']);
    expect(orderTimeline(order({ status: 'refunded' })).at(-1)?.kind).toBe(
      'canceled'
    );
  });
});

describe('railTones', () => {
  it('turns the rail orange from the latest revision request while a revision is open', () => {
    const entries = orderTimeline(
      order({
        revisions: [
          { id: 'r1', note: 'a', createdAt: '2026-12-03T10:00:00Z' },
          { id: 'r2', note: 'b', createdAt: '2026-12-05T10:00:00Z' },
        ],
        messages: [
          {
            id: 'm',
            authorRole: 'buyer',
            authorName: 'Ada',
            body: 'x',
            createdAt: '2026-12-06T10:00:00Z',
          },
        ],
      })
    );
    expect(railTones(entries, true)).toEqual([
      'default',
      'default',
      'default',
      'revision',
      'revision',
    ]);
    expect(railTones(entries, false).every((tone) => tone === 'default')).toBe(
      true
    );
  });
});

describe('headerDate', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  it('waits for the brief with no date until the clock starts', () => {
    expect(
      headerDate({ status: 'awaiting_requirements', dueAt: null }, now)
    ).toEqual({ label: 'waitingForBrief', date: null, late: false });
  });
  it('shows the expected delivery, and "was due" once late', () => {
    expect(
      headerDate({ status: 'in_progress', dueAt: '2026-12-11T12:00:00Z' }, now)
        .label
    ).toBe('expected');
    expect(
      headerDate({ status: 'in_progress', dueAt: '2026-12-09T12:00:00Z' }, now)
    ).toEqual({ label: 'wasDue', date: '2026-12-09T12:00:00Z', late: true });
  });
  it('labels a revision deadline as revision due', () => {
    expect(
      headerDate({ status: 'in_revision', dueAt: '2026-12-11T12:00:00Z' }, now)
        .label
    ).toBe('revisionDue');
  });
});

describe('countdownParts', () => {
  it('splits the time left and stops at zero', () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    expect(countdownParts('2026-12-12T15:04:05Z', now)).toEqual({
      days: 2,
      hours: 3,
      minutes: 4,
      seconds: 5,
    });
    expect(countdownParts('2026-12-09T12:00:00Z', now)).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    });
  });
});

describe('entryActor (who took each step)', () => {
  const at = '2026-12-01T00:00:00Z';
  const order = { paidAt: at };
  it('names the buyer, the seller or the site for every step', () => {
    expect(entryActor({ kind: 'created', id: 'c', at }, order)).toBe('buyer');
    expect(entryActor({ kind: 'brief', id: 'b', at }, order)).toBe('buyer');
    expect(entryActor({ kind: 'reminder', id: 'r', at }, order)).toBe('seller');
    expect(entryActor({ kind: 'skipped', id: 's', at }, order)).toBe('seller');
    expect(entryActor({ kind: 'canceled', id: 'x', at: null }, order)).toBe(
      'system'
    );
    expect(
      entryActor({ kind: 'canceled', id: 'x', at: null }, { paidAt: null })
    ).toBe('buyer');
  });
});

describe('review window (automatic completion)', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  it('counts down to completion while delivered, then reads pending', () => {
    const review = '2026-12-22T12:00:00Z';
    expect(
      headerDate({ status: 'delivered', dueAt: null, reviewDueAt: review }, now)
    ).toEqual({ label: 'autoComplete', date: review, late: false });
    expect(
      headerDate(
        { status: 'delivered', dueAt: null, reviewDueAt: review },
        Date.parse(review)
      ).label
    ).toBe('completionPending');
    expect(headerDate({ status: 'delivered', dueAt: null }, now).label).toBe(
      'delivered'
    );
  });
  it("an automatic completion is the site's step", () => {
    const at = '2026-12-21T00:00:00Z';
    const entry = { kind: 'completed' as const, id: 'completed', at };
    expect(entryActor(entry, { paidAt: at, autoCompletedAt: at })).toBe(
      'system'
    );
    expect(entryActor(entry, { paidAt: at })).toBe('buyer');
    expect(
      headerDate({ status: 'complete', dueAt: null, autoCompletedAt: at }, now)
        .label
    ).toBe('autoCompleted');
  });
});

describe('requests for more time on the rail', () => {
  it('shows the request by the seller and the answer by the buyer or the site', () => {
    const extension = (
      id: string,
      outcome: 'accepted' | 'declined' | 'auto_accepted' | null,
      requestedAt: string,
      decidedAt: string | null
    ) => ({
      id,
      previousDueAt: '2026-12-20T10:00:00Z',
      proposedDueAt: '2026-12-22T10:00:00Z',
      reason: '',
      requestedAt,
      outcome,
      decidedAt,
    });
    const detail = order({
      extensions: [
        extension(
          'a',
          'declined',
          '2026-12-10T10:00:00Z',
          '2026-12-10T12:00:00Z'
        ),
        extension(
          'b',
          'auto_accepted',
          '2026-12-11T10:00:00Z',
          '2026-12-13T10:00:00Z'
        ),
        extension('c', null, '2026-12-14T10:00:00Z', null),
      ],
    });
    const rail = orderTimeline(detail).filter((entry) =>
      entry.kind.startsWith('extension')
    );
    expect(rail.map((entry) => entry.id)).toEqual([
      'extension-a',
      'extension-ended-a',
      'extension-b',
      'extension-ended-b',
      'extension-c',
    ]);
    expect(rail.map((entry) => entryActor(entry, detail))).toEqual([
      'seller',
      'buyer',
      'seller',
      'system',
      'seller',
    ]);
  });
});
