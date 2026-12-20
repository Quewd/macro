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
  await screen.findByTestId('panel');
  fireEvent.click(trigger);
  await waitFor(() => expect(screen.queryByTestId('panel')).toBeNull());
});

it('closes on Escape', async () => {
  render(() => <Demo />);
  fireEvent.click(screen.getByText('Open'));
  const panel = await screen.findByTestId('panel');
  fireEvent.keyDown(panel, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByTestId('panel')).toBeNull());
});
