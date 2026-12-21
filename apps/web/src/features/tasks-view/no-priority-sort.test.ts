import { createRoot, createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { expect, it } from 'vitest';
import {
  taskSortOptions,
  taskSortSummary,
  withoutRetiredTaskSort,
} from './constants';
import { withStartDateFallback } from './primitives/start-date-fallback';
import type { TasksViewState } from './types';

// Eric 12-20: "no High/Medium/Low". Tasks show no priority anywhere, so the
// Sort menus (desktop sliders submenu and the phone sheet, both built from
// taskSortOptions) no longer offer Priority.
it('offers no Priority sort, with start dates on or off', () => {
  for (const startDates of [true, false]) {
    const ids = taskSortOptions(startDates).map((option) => option.id);
    expect(ids).not.toContain('priority');
    expect(ids).toContain('due_date_earliest');
    expect(ids).toContain('status');
  }
});

it('runs a saved Priority sort as the default Due soonest sort', () => {
  expect(withoutRetiredTaskSort([{ id: 'priority' }])).toEqual([
    { id: 'due_date_earliest' },
  ]);
  expect(withoutRetiredTaskSort([{ id: 'priority', reversed: true }])).toEqual([
    { id: 'due_date_earliest' },
  ]);
  const status = [{ id: 'status' as const }];
  expect(withoutRetiredTaskSort(status)).toBe(status);
  expect(withoutRetiredTaskSort([])).toEqual([]);
});

it('a view stored with a Priority sort opens on Due soonest, keeping the stored value', () => {
  createRoot((dispose) => {
    const [state] = createStore<TasksViewState>({
      layout: 'list',
      tab: 'team-tasks',
      search: '',
      groupBy: 'due_date',
      sort: [{ id: 'priority' }],
      facets: {},
      collapsedGroupIds: [],
      collapsedSidebarSectionIds: [],
    });
    const [off, setOff] = createSignal(false);
    const view = withStartDateFallback(state, off);
    expect(view.sort).toEqual([{ id: 'due_date_earliest' }]);
    setOff(true);
    expect(view.sort).toEqual([{ id: 'due_date_earliest' }]);
    expect(state.sort).toEqual([{ id: 'priority' }]);
    dispose();
  });
});

it('drops Priority at every sort level, not only the first', () => {
  expect(
    withoutRetiredTaskSort([{ id: 'status' }, { id: 'priority' }])
  ).toEqual([{ id: 'status' }]);
  expect(
    withoutRetiredTaskSort([
      { id: 'priority' },
      { id: 'title' },
      { id: 'due_date_earliest' },
    ])
  ).toEqual([{ id: 'due_date_earliest' }, { id: 'title' }]);
});

it('the Save view summary never names Priority', () => {
  expect(taskSortSummary([{ id: 'priority' }])).toBe(
    'Due soonest (missing last)'
  );
  expect(taskSortSummary([{ id: 'status' }, { id: 'priority' }])).toBe(
    'Status (option order)'
  );
  expect(taskSortSummary([])).toBe('Default');
});
