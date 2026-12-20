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

it('paints the shared menu-panel chrome, the same as Dropdown', async () => {
  render(() => <Demo />);
  fireEvent.click(screen.getByText('Open'));
  const panel = await screen.findByTestId('panel');
  expect(panel.classList.contains('menu-panel')).toBe(true);
  expect(panel.closest('[data-layer]')).not.toBeNull();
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
