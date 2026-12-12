/**
 * @vitest-environment jsdom
 */
import type { JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  openExternalUrl: vi.fn(),
}));

vi.mock('@solidjs/router', () => ({
  A: (props: { children: JSX.Element } & Record<string, unknown>) => (
    <a {...props}>{props.children}</a>
  ),
  useNavigate: () => mocks.navigate,
}));
vi.mock('@core/auth', () => ({ useIsAuthenticated: () => () => false }));
vi.mock('@core/util/url', () => ({ openExternalUrl: mocks.openExternalUrl }));
vi.mock('./explore-home', async () => {
  const { LiveLink } = await import('../components/explore-sections');
  return {
    ExploreView: () => (
      <LiveLink href="https://quewd.com/studio">create</LiveLink>
    ),
  };
});

import { exploreItemKey, takeExploreReturn } from '../core/explore-access';
import { PublicExplorePage } from './public-explore';

afterEach(() => {
  document.body.innerHTML = '';
  mocks.navigate.mockReset();
});

describe('PublicExplorePage', () => {
  it('takes over from the boot shell', () => {
    const boot = document.createElement('div');
    boot.id = 'boot-shell';
    document.body.appendChild(boot);
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(() => <PublicExplorePage />, container);
    expect(boot.dataset.leaving).toBe('');
  });

  it('shows Log in and Sign up', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(() => <PublicExplorePage />, container);
    expect(
      container
        .querySelector('[data-testid="public-log-in"]')
        ?.getAttribute('href')
    ).toBe('/login');
    expect(
      container
        .querySelector('[data-testid="public-sign-up"]')
        ?.getAttribute('href')
    ).toBe('/signup');
  });

  it('sends an account item to Sign up and back to that Explore item', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(() => <PublicExplorePage />, container);
    container
      .querySelector<HTMLElement>(
        '[data-explore-href="https://quewd.com/studio"]'
      )!
      .click();
    expect(mocks.navigate).toHaveBeenCalledWith('/signup?next=%2Fexplore');
    expect(mocks.openExternalUrl).not.toHaveBeenCalled();
    expect(takeExploreReturn()).toBe(
      exploreItemKey('https://quewd.com/studio', 0)
    );
  });
});
