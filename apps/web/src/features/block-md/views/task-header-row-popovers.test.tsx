/** @vitest-environment jsdom */
import { Popover } from '@kobalte/core/popover';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { Dropdown } from '@ui';
import { createSignal } from 'solid-js';
import { afterEach, expect, it } from 'vitest';
import {
  keepTaskHeaderPopoverOpen,
  popoverOpenChange,
  pressTaskHeaderItem,
  type TaskHeaderRowState,
} from './task-header-row-state';

afterEach(cleanup);

/**
 * The row's three popovers wired as `TaskHeaderRow` wires them (unmocked
 * Dropdown and Kobalte Popover), plus the panel as a plain toggle.
 */
function Row() {
  const [state, setState] = createSignal<TaskHeaderRowState>({
    panelOpen: false,
  });
  const change = (item: 'menu' | 'share' | 'list') => (open: boolean) =>
    setState(popoverOpenChange(state(), item, open));
  return (
    <>
      <button type="button" data-testid="outside">
        Task body
      </button>
      <Dropdown
        open={state().popover === 'menu'}
        onOpenChange={change('menu')}
        modal={false}
      >
        <Dropdown.Trigger>Task actions</Dropdown.Trigger>
        <Dropdown.Content
          aria-label="Task actions"
          onInteractOutside={keepTaskHeaderPopoverOpen}
        >
          <Dropdown.Item>Rename</Dropdown.Item>
        </Dropdown.Content>
      </Dropdown>
      <For2 item="share" label="Share" state={state()} change={change} />
      <For2 item="list" label="Linked items" state={state()} change={change} />
      <button
        type="button"
        aria-pressed={state().panelOpen}
        onClick={() => setState(pressTaskHeaderItem(state(), 'panel'))}
      >
        Side panel
      </button>
    </>
  );
}

function For2(props: {
  item: 'share' | 'list';
  label: string;
  state: TaskHeaderRowState;
  change: (item: 'share' | 'list') => (open: boolean) => void;
}) {
  return (
    <Popover
      open={props.state.popover === props.item}
      onOpenChange={props.change(props.item)}
    >
      <Popover.Trigger>{props.label}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={`${props.label} popover`}
          onInteractOutside={keepTaskHeaderPopoverOpen}
        >
          {props.label} content
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}

const trigger = (name: string) =>
  screen.getByRole('button', { name, hidden: true });

/** A click on the task body, outside the row and its popovers. */
function clickOutside() {
  const outside = screen.getByTestId('outside');
  const init = { button: 0, bubbles: true, cancelable: true };
  outside.dispatchEvent(new MouseEvent('pointerdown', init));
  outside.dispatchEvent(new MouseEvent('mousedown', init));
  outside.dispatchEvent(new MouseEvent('pointerup', init));
  outside.dispatchEvent(new MouseEvent('click', init));
  outside.focus();
}

/**
 * A mouse press on a row icon: the menu toggles on pointer down, popovers on
 * click. jsdom has no PointerEvent, so the press is a MouseEvent.
 */
function pressIcon(name: string) {
  const icon = trigger(name);
  const init = { button: 0, bubbles: true, cancelable: true };
  icon.dispatchEvent(new MouseEvent('pointerdown', init));
  icon.dispatchEvent(new MouseEvent('pointerup', init));
  icon.dispatchEvent(new MouseEvent('click', init));
}

async function expectOpen(name: string, open: boolean) {
  await waitFor(() =>
    expect(
      trigger(name).getAttribute('aria-expanded'),
      `${name} ${open ? 'open' : 'closed'}`
    ).toBe(String(open))
  );
}

it('keeps each popover open through outside clicks until its icon is clicked again', async () => {
  render(() => <Row />);
  for (const name of ['Task actions', 'Share', 'Linked items']) {
    pressIcon(name);
    await expectOpen(name, true);
    clickOutside();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await expectOpen(name, true);
    pressIcon(name);
    await expectOpen(name, false);
  }
});

it('keeps the side panel open while the popovers open, switch and close', async () => {
  render(() => <Row />);
  const panel = trigger('Side panel');
  panel.click();
  expect(panel.getAttribute('aria-pressed')).toBe('true');
  pressIcon('Share');
  await expectOpen('Share', true);
  pressIcon('Linked items');
  await expectOpen('Linked items', true);
  await expectOpen('Share', false);
  clickOutside();
  pressIcon('Linked items');
  await expectOpen('Linked items', false);
  expect(panel.getAttribute('aria-pressed')).toBe('true');
  panel.click();
  expect(panel.getAttribute('aria-pressed')).toBe('false');
});
