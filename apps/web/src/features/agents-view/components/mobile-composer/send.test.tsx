import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileComposerContext } from './context';
import { MobileComposerSend } from './send';

afterEach(cleanup);

function renderSend(onSend: () => void) {
  return render(() => (
    <MobileComposerContext.Provider
      value={{
        collapsed: () => false,
        setAttachmentHeight: () => {},
        setRestActionsWidth: () => {},
      }}
    >
      <MobileComposerSend disabled={false} onSend={onSend} />
    </MobileComposerContext.Provider>
  ));
}

describe('MobileComposerSend', () => {
  // A phone tap blurs the editor on pointer down, the keyboard drops, the box
  // moves and the click lands on nothing: the first Send tap did nothing.
  it('keeps the editor focused when pressed so the first tap sends', () => {
    renderSend(vi.fn());
    const button = screen.getByRole('button', { name: 'Send' });
    expect(fireEvent.pointerDown(button)).toBe(false);
    expect(fireEvent.mouseDown(button)).toBe(false);
  });

  it('sends on click', () => {
    const onSend = vi.fn();
    renderSend(onSend);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
