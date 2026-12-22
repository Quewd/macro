import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { MobileCreateButton } from './MobileCreateButton';
import type { MobileNavViewId } from './mobile-nav-views';
import { pageCreateControl } from './mobile-page-create-control';

afterEach(cleanup);

it('is the blue glass button on phones, like New on desktop', () => {
  render(() => <MobileCreateButton label="Task" onClick={() => {}} />);
  const button = screen.getByRole('button', { name: 'Task' });
  expect(button.classList.contains('quewd-glass-blue')).toBe(true);
});

it('shows a create control only where the page creates something', () => {
  // Home and Calendar keep their quick-create menus.
  expect(pageCreateControl('home', true)).toBe('menu');
  expect(pageCreateControl('calendar', true)).toBe('menu');
  // Chat starts a message or a channel, as the desktop Chat menu does.
  expect(pageCreateControl('channels', true)).toBe('menu');
  expect(pageCreateControl('channels', false)).toBe('menu');
  // Tasks, Email and the rest get their own New button.
  // The quewd. page is a button (Task) until Reminder notifies, then a menu.
  expect(pageCreateControl('tasks', true)).toBe('button');
  expect(pageCreateControl('tasks', true, false, true)).toBe('menu');
  expect(pageCreateControl('mail', true)).toBe('button');
  // Assets has its own floating New, so the page row adds none.
  expect(pageCreateControl('documents', true)).toBeUndefined();
  // Notifications, Explore, Search and Settings create nothing: no generic New.
  for (const view of ['notifications', 'explore', 'search', 'settings'])
    expect(pageCreateControl(view as MobileNavViewId, false)).toBeUndefined();
  expect(pageCreateControl(undefined, false)).toBeUndefined();
  // Notifications is reported as Home (the dock's bell) yet gets no New menu.
  expect(pageCreateControl('home', true, true)).toBeUndefined();
  // Q has its own composer.
  expect(pageCreateControl('agents', true)).toBeUndefined();
});
