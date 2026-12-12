/**
 * @vitest-environment jsdom
 */
import type { JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@solidjs/router', () => ({
  A: (props: { children: JSX.Element } & Record<string, unknown>) => (
    <a {...props}>{props.children}</a>
  ),
}));

import { ExploreVideoProvider } from '../explore-video-context';
import { ExploreVideoTile } from './explore-video-tile';

const tile = {
  key: '1',
  slug: 'voltana-vsl',
  href: '/portfolio?video=voltana-vsl&group=content',
  media: { src: 'loop.mp4', poster: 'poster.jpg' },
};

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.innerHTML = '';
});

function mount(open: (slug: string) => boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const container = document.createElement('div');
  document.body.appendChild(container);
  dispose = render(
    () => (
      <ExploreVideoProvider value={{ open, isOpen: () => false }}>
        <ExploreVideoTile tile={tile} label="Voltana" testId="tile" />
      </ExploreVideoProvider>
    ),
    container
  );
  return container;
}

function press(element: Element, init: MouseEventInit = {}) {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  element.dispatchEvent(event);
  return event;
}

it('opens its video over the page instead of leaving Explore', () => {
  const open = vi.fn(() => true);
  const link = mount(open).querySelector('[data-testid="tile"]')!;
  expect(press(link).defaultPrevented).toBe(true);
  expect(open).toHaveBeenCalledWith('voltana-vsl');
});

it('stays a link for a new tab, and for a video the page does not have', () => {
  const open = vi.fn(() => false);
  const link = mount(open).querySelector('[data-testid="tile"]')!;
  expect(press(link).defaultPrevented).toBe(false);
  open.mockClear();
  press(link, { metaKey: true });
  expect(open).not.toHaveBeenCalled();
});

it('opens from its expand button too', () => {
  const open = vi.fn(() => true);
  press(mount(open).querySelector('[data-testid="explore-tile-expand"]')!);
  expect(open).toHaveBeenCalledWith('voltana-vsl');
});
