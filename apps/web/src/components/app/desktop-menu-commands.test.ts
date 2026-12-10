import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DESKTOP_MENU_COMMAND_IDS,
  type DesktopMenuActions,
  runDesktopMenuCommand,
} from './desktop-menu-commands';

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: vi.fn(),
}));

const makeActions = (): DesktopMenuActions => ({
  settings: vi.fn(),
  'new-chat': vi.fn(),
  'new-tab': vi.fn(),
  'toggle-sidebar': vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  'zoom-reset': vi.fn(),
  'zoom-in': vi.fn(),
  'zoom-out': vi.fn(),
  shortcuts: vi.fn(),
  'check-updates': vi.fn(),
});

describe('runDesktopMenuCommand', () => {
  let actions: DesktopMenuActions;
  beforeEach(() => {
    actions = makeActions();
  });

  it.each([
    'settings',
    'new-chat',
    'back',
    'forward',
    'toggle-sidebar',
    'zoom-in',
    'shortcuts',
    'check-updates',
  ] as const)('runs only the %s action for its menu id', (id) => {
    expect(runDesktopMenuCommand({ id }, actions)).toBe(true);
    for (const other of DESKTOP_MENU_COMMAND_IDS) {
      expect(actions[other]).toHaveBeenCalledTimes(other === id ? 1 : 0);
    }
  });

  it('runs every listed id', () => {
    for (const id of DESKTOP_MENU_COMMAND_IDS) {
      expect(runDesktopMenuCommand({ id }, actions)).toBe(true);
      expect(actions[id]).toHaveBeenCalledTimes(1);
    }
  });

  it('ignores unknown or malformed payloads', () => {
    expect(runDesktopMenuCommand({ id: 'format-disk' }, actions)).toBe(false);
    expect(runDesktopMenuCommand('settings', actions)).toBe(false);
    expect(runDesktopMenuCommand(undefined, actions)).toBe(false);
    for (const id of DESKTOP_MENU_COMMAND_IDS) {
      expect(actions[id]).not.toHaveBeenCalled();
    }
  });
});
