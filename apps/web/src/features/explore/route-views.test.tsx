/**
 * @vitest-environment jsdom
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: '',
  signedInHere: false,
}));
vi.mock('@core/util/cookies', async (original) => ({
  ...(await original<typeof import('@core/util/cookies')>()),
  hasLoginCookie: () => mocks.signedInHere,
}));
vi.mock('@solidjs/router', () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => ({ search: mocks.search }),
}));
vi.mock('./views/explore-home', () => ({ ExploreView: () => null }));

import { OpenPublicExplore } from './route-views';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  mocks.navigate.mockReset();
  mocks.signedInHere = false;
  window.history.replaceState(null, '', '/');
});

function open(search: string) {
  mocks.search = search;
  const container = document.createElement('div');
  dispose = render(() => <OpenPublicExplore />, container);
}

describe('signed-out /explore on the web', () => {
  it('opens the public landing at the root', () => {
    open('');
    expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true });
  });

  it('keeps the query, so a referral link still reaches welcome', () => {
    open('?referral=x');
    expect(mocks.navigate).toHaveBeenCalledWith('/?referral=x', {
      replace: true,
    });
  });

  it('comes back to Explore once a renewing session answers', () => {
    mocks.signedInHere = true;
    window.history.replaceState(null, '', '/app/explore');
    open('');
    expect(mocks.navigate).toHaveBeenCalledWith('/welcome?next=%2Fexplore', {
      replace: true,
    });
  });
});
