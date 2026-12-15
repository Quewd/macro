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
  expect(pickDisplay([laptop, monitor, prompter], undefined)).toBe(prompter);
});

it('keeps the chosen display while it is plugged in', () => {
  expect(pickDisplay([laptop, monitor, prompter], '2')).toBe(monitor);
  expect(pickDisplay([laptop, prompter], '2')).toBe(prompter);
});

it('covers the Quewd window only when there is no other display', () => {
  expect(pickDisplay([laptop, monitor], undefined)).toBe(monitor);
  expect(pickDisplay([laptop], undefined)).toBe(laptop);
  expect(pickDisplay([], undefined)).toBeUndefined();
});
