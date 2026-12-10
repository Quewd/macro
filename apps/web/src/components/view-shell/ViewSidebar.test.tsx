import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { ViewSidebar } from './ViewSidebar';

afterEach(cleanup);

const classes = (name: string) =>
  screen.getByRole('button', { name }).className.split(/\s+/);

it('raises hover and selected rows onto the plate; selected text turns white', () => {
  render(() => (
    <>
      <ViewSidebar.Item active>Selected</ViewSidebar.Item>
      <ViewSidebar.Item>Idle</ViewSidebar.Item>
    </>
  ));
  const selected = classes('Selected');
  const idle = classes('Idle');
  expect(selected).toContain('row-plate');
  expect(selected).toContain('text-ink');
  expect(idle).toContain('not-disabled:hover:row-plate');
  expect(idle).toContain('text-ink-muted');
  expect(idle).not.toContain('text-ink');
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
