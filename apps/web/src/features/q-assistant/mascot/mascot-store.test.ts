import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, it } from 'vitest';
import { DEFAULT_MASCOT } from './mascot';
import { createMascotChoice, mascotKey } from './mascot-store';

afterEach(() => localStorage.clear());

it('saves each person’s iQ apart and reads it back', () => {
  createRoot((dispose) => {
    const [user, setUser] = createSignal<string | undefined>('ana');
    const choice = createMascotChoice(user);
    expect(choice.mascot()).toEqual(DEFAULT_MASCOT);
    choice.update({ character: 'P', gear: ['cap'] });
    expect(JSON.parse(localStorage.getItem(mascotKey('ana'))!)).toMatchObject({
      character: 'P',
      gear: ['cap'],
    });
    setUser('ben');
    expect(choice.mascot()).toEqual(DEFAULT_MASCOT);
    choice.update({ animal: 'fox' });
    setUser('ana');
    expect(choice.mascot()).toMatchObject({ character: 'P', animal: 'none' });
    dispose();
  });
});

it('ignores a broken saved value', () => {
  localStorage.setItem(mascotKey('cy'), '{not json');
  createRoot((dispose) => {
    expect(createMascotChoice(() => 'cy').mascot()).toEqual(DEFAULT_MASCOT);
    dispose();
  });
});

it('redraws every iQ on screen when one of them saves', () => {
  const { a, b, dispose } = createRoot((dispose) => ({
    dispose,
    a: createMascotChoice(() => 'dee'),
    b: createMascotChoice(() => 'dee'),
  }));
  a.update({ character: 'K' });
  expect(b.mascot().character).toBe('K');
  dispose();
});
