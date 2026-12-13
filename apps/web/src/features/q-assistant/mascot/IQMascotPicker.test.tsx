import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IQMascotPicker } from './IQMascotPicker';
import { DEFAULT_MASCOT, faceIndex, type Mascot } from './mascot';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open() {
  const [mascot, setMascot] = createSignal<Mascot>(DEFAULT_MASCOT);
  const onClose = vi.fn();
  render(() => (
    <IQMascotPicker mascot={mascot()} onChange={setMascot} onClose={onClose} />
  ));
  return { mascot, onClose };
}
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

const worn = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

it('goes guy, body, accessories, face on one page', () => {
  open();
  expect(
    screen.getAllByRole('heading').map((heading) => heading.textContent)
  ).toEqual(['Pick your guy', 'Body', 'Accessories', 'Face']);
});

it('dresses iQ at each tap, with nothing to save', () => {
  const { mascot } = open();
  press('Phantom');
  press('Full body');
  press('Cap');
  press('Jetpack');
  press('Panda');
  press('Party');
  expect(mascot()).toEqual({
    character: 'P',
    form: 'full',
    face: faceIndex('Party'),
    gear: ['cap', 'jet'],
    animal: 'panda',
  });
  expect(worn('Cap') && worn('Panda')).toBe(true);
});

it('takes an accessory off with a second tap, and all of them with None', () => {
  const { mascot } = open();
  press('Cap');
  press('Shades');
  press('Fox');
  press('Cap');
  expect(mascot()).toMatchObject({ gear: ['shades'], animal: 'fox' });
  press('Fox');
  expect(mascot().animal).toBe('none');
  press('None');
  expect(mascot().gear).toEqual([]);
  expect(worn('None')).toBe(true);
});

it('offers the crew’s own faces first, Phantom grin and Crew smirk among them', () => {
  const { mascot } = open();
  const faces = within(screen.getByRole('region', { name: 'Face' }))
    .getAllByRole('button')
    .map((button) => button.textContent);
  expect(faces).toHaveLength(47);
  expect(faces.slice(0, 8)).toContain('Crew smirk');
  expect(faces.slice(0, 8)).toContain('Phantom grin');
  press('Phantom grin');
  expect(mascot().face).toBe(faceIndex('Phantom grin'));
});

it('closes on X', () => {
  const { onClose } = open();
  press('Close');
  expect(onClose).toHaveBeenCalledOnce();
});
