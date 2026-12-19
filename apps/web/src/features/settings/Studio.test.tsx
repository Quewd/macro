/** @vitest-environment jsdom */
import { render, screen } from '@solidjs/testing-library';
import { expect, it } from 'vitest';
import { Studio } from './Studio';

// Quewd V2 has no Studio page, so Settings must not send anyone to one.
it('describes Studio without a link to a page that does not exist', () => {
  render(() => <Studio />);
  expect(screen.getByText(/finished edit out/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  expect(document.body.textContent).not.toMatch(/quewd\.com|Open Studio/);
});
