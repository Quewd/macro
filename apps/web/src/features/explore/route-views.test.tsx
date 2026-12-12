/**
 * @vitest-environment jsdom
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), search: '' }));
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
});
