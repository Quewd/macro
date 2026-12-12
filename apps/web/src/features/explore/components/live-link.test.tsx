/**
 * @vitest-environment jsdom
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock('@core/util/url', () => ({ openExternalUrl: mocks.openExternalUrl }));

import { liveHref } from '../core/explore-model';
import { ExploreAccessProvider } from '../explore-access-context';
import { LiveLink } from './explore-sections';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.innerHTML = '';
  mocks.openExternalUrl.mockReset();
});

function click(href: string, requireAccount?: (href: string) => void) {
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
  container.querySelector('a')!.click();
}

describe('LiveLink', () => {
  it('sends a signed-out visitor to Sign up for an account page', () => {
    const requireAccount = vi.fn();
    click(liveHref('/studio'), requireAccount);
    expect(requireAccount).toHaveBeenCalledWith(liveHref('/studio'));
    expect(mocks.openExternalUrl).not.toHaveBeenCalled();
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
