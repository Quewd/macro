import type { CrmContactEntity } from '@entity';
import { createRoot } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createSortState } from '../create-sort-state';
import {
  SORT_CONFIGS,
  TASK_SORT_OPTIONS,
  withoutRetiredSoupSort,
} from './sort-options';

function contact(
  id: string,
  name: string,
  lastInteraction: string
): CrmContactEntity {
  return {
    type: 'crm_contact',
    id,
    name,
    ownerId: 'team-1',
    hidden: false,
    sortTs: lastInteraction,
    updatedAt: lastInteraction,
  };
}

const ROWS = [
  contact('zulu', 'zulu', '2026-01-01T00:00:00Z'),
  // Shows neither a name nor an address.
  contact('nameless', '', '2026-01-05T00:00:00Z'),
  contact('beta', 'Beta', '2026-01-01T00:00:00Z'),
  // Equal names: the newest interaction first, whichever way names run.
  contact('fox-old', 'Foxtrot', '2026-01-02T00:00:00Z'),
  contact('eclair', 'Éclair', '2026-01-01T00:00:00Z'),
  contact('fox-new', 'FOXTROT', '2026-01-03T00:00:00Z'),
  contact('alpha', 'alpha', '2026-01-01T00:00:00Z'),
];

describe('the name sort', () => {
  it('orders loaded rows as the server pages them, either way', () => {
    createRoot((dispose) => {
      const sort = createSortState(SORT_CONFIGS, ['name']);
      const order = () => {
        const compare = sort.active()[0]?.fn;
        return [...ROWS].sort(compare).map((row) => row.id);
      };

      expect(order()).toEqual([
        'alpha',
        'beta',
        'eclair',
        'fox-new',
        'fox-old',
        'zulu',
        'nameless',
      ]);

      sort.flip('name');
      expect(order()).toEqual([
        'zulu',
        'fox-new',
        'fox-old',
        'eclair',
        'beta',
        'alpha',
        'nameless',
      ]);

      dispose();
    });
  });
});

// Eric 12-20, "no High/Medium/Low": tasks show no priority anywhere, so the
// soup view's task Sort menu (desktop dropdown and phone drawer) drops it.
it('the soup task Sort menu offers no Priority', () => {
  const values = TASK_SORT_OPTIONS.map((option) => option.value);
  expect(values).not.toContain('priority');
  expect(values).toEqual(['viewed_at', 'updated_at', 'created_at', 'status']);
});

it('a stored Priority sort runs as the default Updated, at every level', () => {
  expect(withoutRetiredSoupSort(['priority'])).toEqual(['updated_at']);
  expect(withoutRetiredSoupSort(['status', 'priority'])).toEqual(['status']);
  expect(withoutRetiredSoupSort(['priority', 'updated_at', 'name'])).toEqual([
    'updated_at',
    'name',
  ]);
  const kept = ['created_at'];
  expect(withoutRetiredSoupSort(kept)).toBe(kept);
  expect(withoutRetiredSoupSort([])).toEqual([]);
});
