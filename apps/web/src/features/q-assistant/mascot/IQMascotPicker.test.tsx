import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IQMascotPicker } from './IQMascotPicker';
import { DEFAULT_MASCOT, type Mascot } from './mascot';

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

it('wears a ready-made look with one tap', () => {
  const { mascot } = open();
  press('Q black, Full body, Hoodie');
  expect(mascot()).toMatchObject({
    character: 'K',
    form: 'full',
    gear: ['hoodie'],
  });
});

it('edits body, face, accessories, animal and character, then saves', () => {
  const { mascot } = open();
  press('Edit this look');
  press('Full body');
  press('Face');
  press('Party');
  press('Accessories');
  press('Cap');
  press('Shades');
  press('Cap');
  press('Animal');
  press('Panda');
  press('Phantom');
  expect(mascot()).toEqual(DEFAULT_MASCOT);
  press('Save');
  expect(mascot()).toEqual({
    character: 'P',
    form: 'full',
    face: 23,
    gear: ['shades'],
    animal: 'panda',
  });
});

it('drops the draft on Back and closes on X', () => {
  const { mascot, onClose } = open();
  press('New look');
  press('Phantom');
  press('Back');
  expect(mascot()).toEqual(DEFAULT_MASCOT);
  press('Close');
  expect(onClose).toHaveBeenCalledOnce();
});
