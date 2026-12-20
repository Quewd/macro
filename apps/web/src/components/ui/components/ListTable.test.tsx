/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { ListTable } from './ListTable';

afterEach(cleanup);

it('renders a header row of column headers above plain rows', () => {
  render(() => (
    <div role="grid">
      <ListTable.Header>
        <ListTable.Column>Name</ListTable.Column>
        <ListTable.Column>Owner</ListTable.Column>
      </ListTable.Header>
      <ListTable.Row>a</ListTable.Row>
    </div>
  ));
  const rows = screen.getAllByRole('row');
  expect(rows).toHaveLength(2);
  expect(rows[0].hasAttribute('data-list-header')).toBe(true);
  expect(rows[1].hasAttribute('data-list-row')).toBe(true);
  expect(
    screen.getAllByRole('columnheader').map((cell) => cell.textContent)
  ).toEqual(['Name', 'Owner']);
});

it('marks only a selected row as selected', () => {
  render(() => (
    <div role="grid">
      <ListTable.Row selected>a</ListTable.Row>
      <ListTable.Row>b</ListTable.Row>
    </div>
  ));
  const [chosen, other] = screen.getAllByRole('row');
  expect(chosen.getAttribute('aria-selected')).toBe('true');
  expect(other.hasAttribute('aria-selected')).toBe(false);
});
