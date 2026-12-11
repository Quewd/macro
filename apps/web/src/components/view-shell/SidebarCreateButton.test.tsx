import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarCreateButton } from './SidebarCreateButton';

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
  it('opens the create panel, not its own action', async () => {
    const onCreate = vi.fn();
    render(() => <SidebarCreateButton label="New" onCreate={onCreate} />);
    const button = screen.getByRole('button', { name: 'New' });
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.mouseDown(button, { button: 0 });
    fireEvent.click(button, { button: 0, detail: 1 });
    await vi.waitFor(() =>
      expect(palette.setCreateMenuOpen).toHaveBeenCalledWith(true)
    );
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('is the matte black rounded New with a fat +, half the sidebar wide', () => {
    render(() => <SidebarCreateButton label="New" onCreate={() => {}} />);
    const button = screen.getByRole('button', { name: 'New' });
    expect(button.getAttribute('data-variant')).toBe('secondary');
    expect(button.className).toContain('rounded-control');
    expect(button.className).toContain('w-1/2');
    expect(button.classList.contains('w-full')).toBe(false);
    const plus = button.querySelector('[data-sidebar-new-icon]');
    expect(plus?.getAttribute('data-macro-icon')).toBe('plus');
    expect(plus?.getAttribute('class')).toContain('stroke-[3]');
  });
});
