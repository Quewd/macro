import { describe, expect, it } from 'vitest';
import {
  quewEmptyText,
  quewFilterOf,
  quewFilterState,
  quewOpenCountLabel,
  quewScopeOf,
  showsQuewScope,
  withQuewScope,
} from './quew-scope';

describe('Quew tabs (legacy Active / Past)', () => {
  it('reads the default open statuses as Active, in any order', () => {
    expect(
      quewScopeOf({ status: ['not-started', 'in-review', 'in-progress'] })
    ).toBe('active');
  });
  it('reads completed and canceled as Past', () => {
    expect(quewScopeOf({ status: ['completed', 'canceled'] })).toBe('past');
  });
  it('a custom status choice is neither tab', () => {
    expect(quewScopeOf({ status: ['completed'] })).toBeUndefined();
    expect(quewScopeOf({})).toBeUndefined();
  });
  it('switching tabs keeps the other facets', () => {
    const next = withQuewScope({ status: ['in-review'], tags: ['t1'] }, 'past');
    expect(next).toEqual({ status: ['canceled', 'completed'], tags: ['t1'] });
    expect(quewScopeOf(next)).toBe('past');
  });
});

describe('Quew status filters (legacy ⋯ menu)', () => {
  const base = { tags: ['t1'] };
  it.each(['all', 'late', 'incomplete', 'delivered'] as const)(
    '%s round-trips',
    (filter) => {
      const state = quewFilterState(base, filter);
      expect(state.facets.tags).toEqual(['t1']);
      expect(quewFilterOf(state.facets, state.dueDate)).toBe(filter);
    }
  );
  it('Late is open work past due, never delivered work', () => {
    const state = quewFilterState(base, 'late');
    expect(state.facets.status).not.toContain('in-review');
    expect(state.dueDate).toEqual({ type: 'overdue' });
  });
  it('Past is not an Active filter', () => {
    expect(
      quewFilterOf({ status: ['completed', 'canceled'] }, undefined)
    ).toBeUndefined();
  });
});

describe('Quew header and empty text', () => {
  it('counts open tasks like legacy', () => {
    expect(quewOpenCountLabel(1)).toBe('1 open task');
    expect(quewOpenCountLabel(0)).toBe('0 open tasks');
    expect(quewOpenCountLabel(12)).toBe('12 open tasks');
  });
  it('says what is empty', () => {
    expect(quewEmptyText({ scope: 'active', filter: 'all' })).toBe(
      'No open tasks.'
    );
    expect(quewEmptyText({ scope: 'past', filter: undefined })).toBe(
      'No finished tasks yet.'
    );
    expect(quewEmptyText({ scope: undefined, filter: 'late' })).toBe(
      'Nothing matches this view.'
    );
  });
});

describe('must not break: Active never shows finished work', () => {
  it('Active and its filters leave out completed and canceled', () => {
    const states = [
      withQuewScope({}, 'active'),
      ...(['all', 'late', 'incomplete', 'delivered'] as const).map(
        (filter) => quewFilterState({}, filter).facets
      ),
    ];
    for (const facets of states) {
      expect(facets.status).not.toContain('completed');
      expect(facets.status).not.toContain('canceled');
    }
    expect(withQuewScope({}, 'past').status).toEqual(['canceled', 'completed']);
  });
});

describe('showsQuewScope', () => {
  it('shows on the built-in tabs list and board only, never over a saved view', () => {
    expect(
      showsQuewScope({
        savedViewActive: false,
        tab: 'my-tasks',
        layout: 'list',
      })
    ).toBe(true);
    expect(
      showsQuewScope({
        savedViewActive: false,
        tab: 'my-tasks',
        layout: 'board',
      })
    ).toBe(true);
    expect(
      showsQuewScope({
        savedViewActive: false,
        tab: 'my-tasks',
        layout: 'calendar',
      })
    ).toBe(false);
    expect(
      showsQuewScope({
        savedViewActive: false,
        tab: 'my-tasks',
        layout: 'gantt',
      })
    ).toBe(false);
    expect(
      showsQuewScope({ savedViewActive: true, tab: 'my-tasks', layout: 'list' })
    ).toBe(false);
  });
});
