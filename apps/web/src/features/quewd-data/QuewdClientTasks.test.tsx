import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';
import type { QuewdItem } from './model';

// A Quewd client's list under legacy's tabs: Active never shows finished
// work, Past lists it, and an empty Active points at Past only when Past has
// something.
const data = { items: [] as QuewdItem[] };
vi.mock('./queries', () => ({
  useQuewdItems: () => ({
    items: () => data.items,
    ready: () => true,
    error: () => false,
    retry: () => {},
  }),
}));
const { QuewdClientTasks } = await import('./QuewdClientTasks');

const task = (id: string, stage: string): QuewdItem => ({
  kind: 'task',
  quewdId: id,
  metadata: { title: id, brandId: 'b1', stage },
});
const client = { id: 'b1', name: 'Shipforce' };
const listed = () =>
  [...document.querySelectorAll('[data-quewd-task]')].map((row) =>
    row.getAttribute('data-quewd-task')
  );

describe('a Quewd client under the Active and Past tabs', () => {
  it('lists open work under Active and finished work under Past', () => {
    data.items = [task('open', 'In Progress'), task('done', 'Completed')];
    const active = render(() => (
      <QuewdClientTasks client={client} scope="active" slice="all" />
    ));
    expect(listed()).toEqual(['open']);
    active.unmount();
    render(() => <QuewdClientTasks client={client} scope="past" slice="all" />);
    expect(listed()).toEqual(['done']);
  });

  it('points an empty Active at Past only when Past has work', () => {
    data.items = [task('done', 'Approved')];
    const onOpenPast = vi.fn();
    const withPast = render(() => (
      <QuewdClientTasks
        client={client}
        scope="active"
        slice="all"
        onOpenPast={onOpenPast}
      />
    ));
    expect(screen.getByText('No open tasks.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Past' }));
    expect(onOpenPast).toHaveBeenCalled();
    withPast.unmount();
    data.items = [];
    render(() => (
      <QuewdClientTasks
        client={client}
        scope="active"
        slice="all"
        onOpenPast={onOpenPast}
      />
    ));
    expect(screen.queryByRole('button', { name: 'Open Past' })).toBeNull();
  });
});
