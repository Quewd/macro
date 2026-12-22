import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

afterEach(() => {
  cleanup();
  for (const sheet of document.querySelectorAll('[data-test-sheet]'))
    sheet.remove();
});

/** A touch sheet (a picker) portaled beside the dialog, as corvu does. */
function openSheet(before = false) {
  const sheet = document.createElement('div');
  sheet.setAttribute('data-corvu-drawer-content', '');
  sheet.setAttribute('data-test-sheet', '');
  sheet.innerHTML = '<button>Tomorrow</button>';
  if (before) document.body.prepend(sheet);
  else document.body.append(sheet);
  return sheet;
}

const renderDialog = (onOpenChange: (open: boolean) => void) =>
  render(() => (
    <Dialog open onOpenChange={onOpenChange} aria-label="Composer">
      <button type="button">Inside</button>
    </Dialog>
  ));

describe('Dialog under a touch sheet', () => {
  it('stays open when the sheet over it is tapped', async () => {
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await screen.findByText('Inside');
    const sheet = openSheet();
    const option = sheet.querySelector('button');
    if (!option) throw new Error('no option');
    // Kobalte listens for outside pointers from the next task on.
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.pointerDown(option);
    fireEvent.pointerUp(option);
    fireEvent.click(option);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('leaves Escape to the sheet above it', async () => {
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    const inside = await screen.findByText('Inside');
    openSheet();
    fireEvent.keyDown(inside, { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('still closes on Escape with no sheet above it', async () => {
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    const inside = await screen.findByText('Inside');
    fireEvent.keyDown(inside, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('still closes on a tap in a sheet underneath it', async () => {
    const sheet = openSheet(true);
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await screen.findByText('Inside');
    const option = sheet.querySelector('button');
    if (!option) throw new Error('no option');
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.pointerDown(option);
    fireEvent.pointerUp(option);
    fireEvent.click(option);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
