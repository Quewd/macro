import { requestHomeComposerFocus } from '@app/features/home/composer-focus-request';
import { registerHotkey } from '@core/hotkey/hotkeys';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { navigateToSidebarView } from './app-sidebar/sidebar';
import {
  registerNewChatHotkey,
  settingsHotkeys,
  startNewChat,
} from './desktop-shortcuts';

const platform = vi.hoisted(() => ({ desktop: false }));

vi.mock('@core/util/platform', () => ({
  isDesktopPlatform: () => platform.desktop,
}));

vi.mock('@core/hotkey/hotkeys', () => ({
  registerHotkey: vi.fn(),
}));

vi.mock('./app-sidebar/sidebar', () => ({
  navigateToSidebarView: vi.fn(),
}));

vi.mock('@app/features/home/composer-focus-request', () => ({
  requestHomeComposerFocus: vi.fn(),
}));

const openWithSplit = vi.fn();

describe('desktop shortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    platform.desktop = false;
  });

  it('puts Cmd+, first for Settings in the desktop app and keeps Cmd+;', () => {
    platform.desktop = true;
    expect(settingsHotkeys()).toEqual(['cmd+,', 'cmd+;']);
  });

  it('keeps only Cmd+; for Settings on the web', () => {
    platform.desktop = false;
    expect(settingsHotkeys()).toBe('cmd+;');
  });

  it('registers Cmd+N for a new chat only in the desktop app', () => {
    registerNewChatHotkey(openWithSplit as never);
    expect(registerHotkey).not.toHaveBeenCalled();

    platform.desktop = true;
    registerNewChatHotkey(openWithSplit as never);
    expect(registerHotkey).toHaveBeenCalledTimes(1);
    const options = vi.mocked(registerHotkey).mock.calls[0]![0];
    expect(options.hotkey).toBe('cmd+n');
    expect(options.hotkeyToken).toBe('global.newChat');
    expect(options.runWithInputFocused).toBe(true);
  });

  it('opens Home from the hotkey and asks for the composer', () => {
    platform.desktop = true;
    registerNewChatHotkey(openWithSplit as never);
    const options = vi.mocked(registerHotkey).mock.calls[0]![0];
    const event = new KeyboardEvent('keydown', { key: 'n', metaKey: true });

    expect(options.keyDownHandler(event)).toBe(true);
    expect(navigateToSidebarView).toHaveBeenCalledWith(
      expect.objectContaining({
        viewId: 'home',
        referredFrom: 'hotkey',
        shiftKey: false,
        openWithSplit,
      })
    );
    expect(requestHomeComposerFocus).toHaveBeenCalledTimes(1);
  });

  it('starts a new chat the same way from the menu', () => {
    startNewChat(openWithSplit as never);
    expect(navigateToSidebarView).toHaveBeenCalledWith(
      expect.objectContaining({ viewId: 'home', referredFrom: 'hotkey' })
    );
    expect(requestHomeComposerFocus).toHaveBeenCalledTimes(1);
  });
});
