import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';
import { QHero } from './QHero';

afterEach(() => {
  cleanup();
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
