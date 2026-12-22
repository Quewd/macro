import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IQPicker } from './IQPicker';
import { DEFAULT_IQ_LOOK, type IQLook } from './look';

// jsdom has no 2D canvas; the drawings skip drawing without one.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function open(start: IQLook = DEFAULT_IQ_LOOK) {
  const [look, setLook] = createSignal<IQLook>(start);
  const onClose = vi.fn();
  render(() => <IQPicker look={look()} onChange={setLook} onClose={onClose} />);
  return { look, onClose };
}

const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

const choicesIn = (step: string) =>
  within(screen.getByRole('region', { name: step }))
    .getAllByRole('button')
    .map((button) => button.textContent);

it('asks two things only: a character, then a style', () => {
  open();
  expect(
    screen.getAllByRole('heading').map((heading) => heading.textContent)
  ).toEqual(['Pick a character', 'Pick a style']);
  expect(choicesIn('Pick a character')).toEqual(['Orb', 'Floater']);
  expect(choicesIn('Pick a style')).toEqual([
    'Glass core',
    'Waves',
    'Sand',
    'Liquid',
  ]);
});

it('picks a character, then one of its styles', () => {
  const { look } = open();
  press('Floater');
  expect(look()).toEqual({ character: 'floater', style: 'floater-3d' });
  expect(choicesIn('Pick a style')).toEqual([
    'Clean 3D',
    'Glass',
    'Flat',
    'Comic',
  ]);
  press('Comic');
  expect(look()).toEqual({ character: 'floater', style: 'floater-comic' });
  expect(
    screen.getByRole('button', { name: 'Comic' }).getAttribute('aria-pressed')
  ).toBe('true');
});

it('keeps the style when the same character is picked again', () => {
  const { look } = open({ character: 'orb', style: 'sand' });
  press('Orb');
  expect(look()).toEqual({ character: 'orb', style: 'sand' });
});

it('closes on X', () => {
  const { onClose } = open();
  press('Close');
  expect(onClose).toHaveBeenCalledOnce();
});
