import { expect, it } from 'vitest';
import { DEFAULT_PEDAL_MAP, keyAction, pedalAction } from './controls';

it('accepts the keys page-turn pedals type', () => {
  const actions = ['PageUp', ' ', 'PageDown', 'ArrowLeft', 'ArrowRight'].map(
    (key) => keyAction({ key })
  );
  expect(actions).toEqual(['back', 'toggle', 'forward', 'back', 'forward']);
  expect(keyAction({ key: 'ArrowUp' })).toBe('rowBack');
  expect(keyAction({ key: 'ArrowDown' })).toBe('rowForward');
});

it('leaves shortcuts and other keys alone', () => {
  expect(keyAction({ key: 'ArrowLeft', metaKey: true })).toBeUndefined();
  expect(keyAction({ key: 'k' })).toBeUndefined();
  expect(keyAction({ key: 'constructor' })).toBeUndefined();
});

it('plays or pauses once for a key held down', () => {
  expect(keyAction({ key: ' ', repeat: true })).toBeUndefined();
  expect(keyAction({ key: 'ArrowDown', repeat: true })).toBe('rowForward');
});

it('maps the three pedal keys to back, play or pause, forward by default', () => {
  expect([0, 1, 2].map((key) => pedalAction(DEFAULT_PEDAL_MAP, key))).toEqual([
    'back',
    'toggle',
    'forward',
  ]);
  expect(pedalAction(['none', 'faster', 'start'], 0)).toBeUndefined();
  expect(pedalAction(['none', 'faster', 'start'], 1)).toBe('faster');
  expect(pedalAction(DEFAULT_PEDAL_MAP, 7)).toBeUndefined();
});
