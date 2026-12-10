import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarCreateButton } from './SidebarCreateButton';
import { ViewCreateButton } from './ViewCreateButton';

const palette = vi.hoisted(() => ({ setCreateMenuOpen: vi.fn() }));
vi.mock('@app/features/command/Launcher', () => palette);
vi.mock('@core/mobile/isTouchDevice', () => ({ isTouchDevice: () => false }));

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

afterEach(() => {
  cleanup();
  palette.setCreateMenuOpen.mockClear();
});

describe('the sidebar New', () => {
  it('starts a new chat once and never opens the create search', async () => {
    const onCreate = vi.fn();
    render(() => <SidebarCreateButton label="New chat" onCreate={onCreate} />);
    const button = screen.getByRole('button', { name: 'New chat' });
    expect(button.getAttribute('aria-haspopup')).toBeNull();
    fireEvent.mouseDown(button, { button: 0 });
    fireEvent.click(button, { button: 0, detail: 1 });
    await Promise.resolve();
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(palette.setCreateMenuOpen).not.toHaveBeenCalled();
  });

  it('keeps the create palette for a plain navigation New', async () => {
    render(() => <ViewCreateButton presentation="sidebar" />);
    fireEvent.click(screen.getByRole('button'), { button: 0 });
    await vi.waitFor(() =>
      expect(palette.setCreateMenuOpen).toHaveBeenCalledWith(true)
    );
  });
});
