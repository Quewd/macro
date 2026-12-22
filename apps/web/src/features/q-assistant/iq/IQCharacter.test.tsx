import { render } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IQCharacter } from './IQCharacter';
import type { IQKind } from './quewd-iq';

let queue: FrameRequestCallback[];
let reduce: boolean;

beforeEach(() => {
  queue = [];
  reduce = false;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queue.push(callback);
    return queue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('reduce'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // Canvas drawing is out of scope here: no context, so only SVG kinds draw.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const host = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-iq-character]');

it('clears its drawing when it leaves the page', () => {
  const view = render(() => <IQCharacter kind="floater-3d" />);
  expect(host(view.container)?.querySelector('svg')).not.toBeNull();
  const el = host(view.container);
  view.unmount();
  expect(el?.innerHTML).toBe('');
  expect(el?.classList.contains('qiq')).toBe(false);
});

it('draws the new kind when the kind changes, and only that one', () => {
  const [kind, setKind] = createSignal<IQKind>('floater-3d');
  const view = render(() => <IQCharacter kind={kind()} />);
  setKind('floater-comic');
  const el = host(view.container);
  expect(el?.dataset.iqCharacter).toBe('floater-comic');
  // Each floater's art carries its own id prefix: comic's is there, 3D's is gone.
  expect(el?.querySelector('[id^="iqcf"]')).not.toBeNull();
  expect(el?.querySelector('[id^="iqe"]')).toBeNull();
  view.unmount();
});

it('holds still for people who ask for reduced motion', () => {
  reduce = true;
  const view = render(() => <IQCharacter kind="floater-flat" state="talk" />);
  const el = host(view.container);
  expect(el?.classList.contains('still')).toBe(true);
  expect(el?.classList.contains('talk')).toBe(true);
  view.unmount();
});

it('moves when motion is allowed', () => {
  const view = render(() => <IQCharacter kind="floater-glass" />);
  expect(host(view.container)?.classList.contains('still')).toBe(false);
  view.unmount();
});
