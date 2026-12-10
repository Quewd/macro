import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeViewAllRow } from './HomeSectionHeader';

afterEach(cleanup);

it('keeps View all hidden until the list reaches its end, then shows a centred plate button', () => {
  const [atEnd, setAtEnd] = createSignal(false);
  const onViewAll = vi.fn();
  render(() => <HomeViewAllRow shown={atEnd()} onViewAll={onViewAll} />);
  const button = screen.getByRole('button', { name: 'View all' });
  const cell = button.parentElement as HTMLElement;

  expect(button.className).toContain('opacity-0');
  expect(button.className).toContain('pointer-events-none');
  expect(button.hasAttribute('data-shown')).toBe(false);

  setAtEnd(true);
  expect(button.className).toContain('opacity-100');
  expect(button.className).not.toContain('pointer-events-none');
  expect(button.className).toContain('row-plate');
  expect(button.hasAttribute('data-shown')).toBe(true);
  expect(cell.className).toContain('justify-center');

  fireEvent.click(button);
  expect(onViewAll).toHaveBeenCalledOnce();
});
