import { expect, it } from 'vitest';
import { type PromptDisplay, pickDisplay } from './displays';

const display = (id: string, name: string, current = false): PromptDisplay => ({
  id,
  name,
  current,
  width: 1920,
  height: 1080,
});
const laptop = display('1', 'Built-in Display', true);
const monitor = display('2', 'Studio Display');
const prompter = display('3', 'Elgato Prompter XL');

it('finds the prompter by its name', () => {
  expect(pickDisplay([laptop, monitor, prompter], undefined, null)).toBe(
    prompter
  );
});

it('keeps the picked display while it is plugged in', () => {
  expect(pickDisplay([laptop, monitor, prompter], '2', null)).toBe(monitor);
  expect(pickDisplay([laptop, prompter], '2', null)).toBe(prompter);
});

it('uses the display from last time, also under a new number', () => {
  const all = [laptop, monitor, prompter];
  expect(pickDisplay(all, undefined, monitor)).toBe(monitor);
  expect(pickDisplay(all, undefined, { id: '9', name: 'Studio Display' })).toBe(
    monitor
  );
  // Another display that got the old number is not the one from last time.
  expect(pickDisplay(all, undefined, { id: '2', name: 'Gone' })).toBe(prompter);
});

it('covers the display Quewd is on only when it was picked', () => {
  expect(pickDisplay([laptop, monitor], undefined, null)).toBe(monitor);
  expect(pickDisplay([laptop], undefined, null)).toBeUndefined();
  expect(pickDisplay([laptop], undefined, laptop)).toBeUndefined();
  expect(
    pickDisplay([display('3', 'Elgato Prompter XL', true)], undefined, null)
  ).toBeUndefined();
  expect(pickDisplay([laptop], '1', null)).toBe(laptop);
});
