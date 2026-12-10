import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { ViewSidebar } from './ViewSidebar';

afterEach(cleanup);

const classes = (name: string) =>
  screen.getByRole('button', { name }).className.split(/\s+/);

it('gives the selected row the same flat grey fill as hover, with no glow', () => {
  render(() => (
    <>
      <ViewSidebar.Item active>Selected</ViewSidebar.Item>
      <ViewSidebar.Item>Idle</ViewSidebar.Item>
    </>
  ));
  const selected = classes('Selected');
  const idle = classes('Idle');
  expect(selected).toContain('bg-hover');
  expect(idle).toContain('not-disabled:hover:bg-hover');
  expect(selected).not.toContain('selected-glow');
  expect(screen.getByRole('button', { name: 'Selected' })).toHaveProperty(
    'ariaCurrent',
    'page'
  );
});

it('keeps a visible keyboard focus ring', () => {
  render(() => <ViewSidebar.Item>Row</ViewSidebar.Item>);
  const row = classes('Row');
  expect(row).toContain('focus-visible:outline-solid');
  expect(row).toContain('focus-visible:outline-accent');
});
