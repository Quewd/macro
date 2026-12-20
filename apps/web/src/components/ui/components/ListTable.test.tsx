/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { ListTable } from './ListTable';

afterEach(cleanup);

it('paints the header and rows with the list tokens', () => {
  render(() => (
    <div role="grid">
      <ListTable.Header data-testid="header">
        <ListTable.Column>Name</ListTable.Column>
      </ListTable.Header>
      <ListTable.Row data-testid="row">a</ListTable.Row>
    </div>
  ));
  expect(
    screen.getByTestId('header').classList.contains('bg-list-header')
  ).toBe(true);
  expect(screen.getByTestId('row').classList.contains('bg-list-row')).toBe(
    true
  );
  expect(screen.getByRole('columnheader').textContent).toBe('Name');
});

it('marks a selected row and gives it the selected fill', () => {
  render(() => (
    <ListTable.Row data-testid="row" selected>
      a
    </ListTable.Row>
  ));
  const row = screen.getByTestId('row');
  expect(row.getAttribute('aria-selected')).toBe('true');
  expect(row.classList.contains('bg-row-selected')).toBe(true);
});
