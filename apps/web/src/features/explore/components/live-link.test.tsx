/**
 * @vitest-environment jsdom
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock('@core/util/url', () => ({ openExternalUrl: mocks.openExternalUrl }));

import { exploreItemKey } from '../core/explore-access';
import { liveHref } from '../core/explore-model';
import { ExploreAccessProvider } from '../explore-access-context';
import { LiveLink } from './explore-sections';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.innerHTML = '';
  mocks.openExternalUrl.mockReset();
});

function click(
  href: string,
  requireAccount?: (itemKey: string) => void,
  event?: MouseEvent
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  dispose = render(
    () => (
      <ExploreAccessProvider value={{ requireAccount }}>
        <LiveLink href={href}>item</LiveLink>
      </ExploreAccessProvider>
    ),
    container
  );
  const link = container.querySelector('a')!;
  if (event) link.dispatchEvent(event);
  else link.click();
}

describe('LiveLink', () => {
  it('sends a signed-out visitor to Sign up for an account page', () => {
    const requireAccount = vi.fn();
    click(liveHref('/studio'), requireAccount);
    expect(requireAccount).toHaveBeenCalledWith(
      exploreItemKey(liveHref('/studio'), 0)
    );
    expect(mocks.openExternalUrl).not.toHaveBeenCalled();
  });

  it('sends a middle click on an account page to Sign up too', () => {
    const requireAccount = vi.fn();
    const aux = new MouseEvent('auxclick', {
      button: 1,
      bubbles: true,
      cancelable: true,
    });
    click(liveHref('/studio'), requireAccount, aux);
    expect(requireAccount).toHaveBeenCalledOnce();
    expect(aux.defaultPrevented).toBe(true);
  });

  it('opens a view-only page for a signed-out visitor', () => {
    const requireAccount = vi.fn();
    click(liveHref('/portfolio?group=shorts'), requireAccount);
    expect(requireAccount).not.toHaveBeenCalled();
    expect(mocks.openExternalUrl).toHaveBeenCalledWith(
      liveHref('/portfolio?group=shorts')
    );
  });

  it('opens every page inside the signed-in app', () => {
    click(liveHref('/studio'));
    expect(mocks.openExternalUrl).toHaveBeenCalledWith(liveHref('/studio'));
  });
});
