/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { Popover } from './Popover';

afterEach(cleanup);

// Kobalte keeps a closed panel mounted until its exit animation ends, which
// jsdom never fires, so "closed" is the trigger's aria-expanded and the
// panel's data-closed (the same check the other popover tests use).
function expectClosed(trigger: HTMLElement, panel: HTMLElement) {
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(panel.hasAttribute('data-closed')).toBe(true);
}

function Demo() {
  return (
    <div>
      <button type="button">outside</button>
      <Popover>
        <Popover.Trigger>Open</Popover.Trigger>
        <Popover.Content data-testid="panel">Panel body</Popover.Content>
      </Popover>
    </div>
  );
}

it('floats in a portal on a menu layer, outside the page that opened it', async () => {
  const { container } = render(() => <Demo />);
  fireEvent.click(screen.getByText('Open'));
  const panel = await screen.findByTestId('panel');
  expect(container.contains(panel)).toBe(false);
  expect(panel.closest('[data-layer]')).not.toBeNull();
  expect(panel.getAttribute('role')).toBe('dialog');
});

it('opens on a click and closes on a second click of the trigger', async () => {
  render(() => <Demo />);
  const trigger = screen.getByText('Open');
  fireEvent.click(trigger);
  const panel = await screen.findByTestId('panel');
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(trigger);
  await waitFor(() => expectClosed(trigger, panel));
});

it('closes on Escape', async () => {
  render(() => <Demo />);
  const trigger = screen.getByText('Open');
  fireEvent.click(trigger);
  const panel = await screen.findByTestId('panel');
  fireEvent.keyDown(panel, { key: 'Escape' });
  await waitFor(() => expectClosed(trigger, panel));
});
