import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const split = vi.hoisted(() => ({ panel: undefined as unknown }));
vi.mock('@components/app/split-layout/layoutUtils', () => ({
  useSplitPanel: () => split.panel,
}));

import { QHero } from './QHero';

// jsdom has no ResizeObserver.
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  split.panel = undefined;
  vi.unstubAllGlobals();
});

const motion = (reduce: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: reduce && query.includes('reduce'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList
  );

it('names iQ under the swirl, close, with no buttons of its own', () => {
  motion(false);
  const view = render(() => <QHero />);
  expect(screen.getByRole('img', { name: 'iQ' }).textContent).toBe('iQ');
  expect(view.container.querySelectorAll('button').length).toBe(0);
  const word = view.container.querySelector('[data-quewd-wordmark="iQ"]');
  expect(word?.getAttribute('class')).toContain('mt-1');
});

it('keeps only the black wash at the top: no blue glow or blue backdrop', () => {
  motion(false);
  const view = render(() => <QHero />);
  const html = view.container.innerHTML;
  expect(html).not.toContain('blur-');
  expect(html).not.toMatch(
    /bg-\(--quewd-brand-cyan\)|bg-accent|from-\(--quewd/
  );
  expect(view.container.querySelector('[data-q-wash]')).not.toBeNull();
});

it('tumbles the swirl in 3D, frame by frame', async () => {
  motion(false);
  const view = render(() => <QHero />);
  const spin = view.container.querySelector<HTMLElement>('[data-q-swirl-spin]');
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(spin?.style.transform).toMatch(/^matrix3d\(/);
});

it('holds the swirl still under reduced motion', async () => {
  motion(true);
  const view = render(() => <QHero />);
  const spin = view.container.querySelector<HTMLElement>('[data-q-swirl-spin]');
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(spin?.style.transform ?? '').toBe('');
});

it('puts iQ itself where the swirl and word were, keeping the wash', () => {
  motion(false);
  const view = render(() => <QHero mark={<span data-mark>iQ</span>} />);
  expect(view.container.querySelector('[data-q-swirl]')).toBeNull();
  expect(view.container.querySelector('[data-quewd-wordmark]')).toBeNull();
  expect(view.container.querySelector('[data-mark]')).not.toBeNull();
  expect(view.container.querySelector('[data-q-wash]')).not.toBeNull();
});

it('runs the thread behind the title bar and floats iQ over it, until it leaves', () => {
  motion(false);
  const root = document.createElement('div');
  document.body.append(root);
  const contentBehindHeader = createSignal(false);
  split.panel = { panelRef: () => root, contentBehindHeader };
  const view = render(() => <QHero mark={<span data-mark>iQ</span>} />);
  expect(contentBehindHeader[0]()).toBe(true);
  expect(root.querySelector('[data-mark]')).not.toBeNull();
  view.unmount();
  expect(contentBehindHeader[0]()).toBe(false);
  root.remove();
});

it('centers iQ over the conversation, not the side list beside it', () => {
  motion(false);
  const root = document.createElement('div');
  document.body.append(root);
  root.getBoundingClientRect = () => new DOMRect(56, 0, 1384, 900);
  const rect = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(417, 0, 1023, 96));
  split.panel = {
    panelRef: () => root,
    contentBehindHeader: createSignal(false),
  };
  render(() => <QHero mark={<span data-mark>iQ</span>} />);
  const hero = root.querySelector<HTMLElement>('[data-q-hero]');
  expect(hero?.style.left).toBe('361px');
  expect(hero?.style.width).toBe('1023px');
  rect.mockRestore();
  root.remove();
});
