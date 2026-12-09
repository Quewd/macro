import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { MobileCreateButton } from './MobileCreateButton';

afterEach(cleanup);

it('is the blue glass button on phones, like New on desktop', () => {
  render(() => <MobileCreateButton label="Task" onClick={() => {}} />);
  const button = screen.getByRole('button', { name: 'Task' });
  expect(button.classList.contains('quewd-glass-blue')).toBe(true);
});
