import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { Dialog } from '@ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inSheetAbove, sheetAbove } from './sheet-above';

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

/** A dialog wired as PopoverSplitRenderer wires the popover composer. */
const renderDialog = (onOpenChange: (open: boolean) => void) => {
  let content: HTMLElement | undefined;
  return render(() => (
    <Dialog
      open
      onOpenChange={onOpenChange}
      aria-label="Composer"
      contentRef={(element) => {
        content = element;
      }}
      onEscapeKeyDown={(event) => {
        if (sheetAbove(content)) event.preventDefault();
      }}
      onPointerDownOutside={(event) => {
        if (inSheetAbove(content, event.detail.originalEvent.target))
          event.preventDefault();
      }}
    >
      <button type="button">Inside</button>
    </Dialog>
  ));
};

describe('a plain Dialog (no handlers) is unchanged', () => {
  it('closes on a tap in a sheet over it', async () => {
    const onOpenChange = vi.fn();
    render(() => (
      <Dialog open onOpenChange={onOpenChange} aria-label="Plain">
        <button type="button">Plain inside</button>
      </Dialog>
    ));
    await screen.findByText('Plain inside');
    const option = openSheet().querySelector('button');
    if (!option) throw new Error('no option');
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.pointerDown(option);
    fireEvent.pointerUp(option);
    fireEvent.click(option);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('the popover composer under a touch sheet', () => {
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
