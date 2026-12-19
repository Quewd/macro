/**
 * @vitest-environment jsdom
 */
import { MemoryRouter, Route } from '@solidjs/router';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { ExploreAccessProvider } from '../explore-access-context';
import { ExploreAbout } from './explore-about';

afterEach(() => {
  document.body.innerHTML = '';
});

function page(requireAccount?: (itemKey: string) => void) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(
    () => (
      <MemoryRouter>
        <Route
          path="*"
          component={() => (
            <ExploreAccessProvider value={{ requireAccount }}>
              <ExploreAbout />
            </ExploreAccessProvider>
          )}
        />
      </MemoryRouter>
    ),
    container
  );
  return container;
}

it('tells a signed-out visitor why Quewd asks for Google data', () => {
  const home = page(() => {});
  expect(home.textContent).toContain('Connecting Gmail and Google Calendar');
  expect(
    [...home.querySelectorAll('a')].map((link) => link.getAttribute('href'))
  ).toContain('/privacy');
});

it('stays off Explore inside the app', () => {
  expect(page().textContent).toBe('');
});
