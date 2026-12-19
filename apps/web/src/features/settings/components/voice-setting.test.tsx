/**
 * @vitest-environment jsdom
 */

import {
  holdToTalkKey,
  pasteIntoOtherApps,
  setHoldToTalkKey,
  setPasteIntoOtherApps,
} from '@app/features/dictation/settings';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceSetting } from './voice-setting';

const platform = vi.hoisted(() => ({ mac: true }));
vi.mock('@core/util/platform', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isMacDesktopPlatform: () => platform.mac,
}));
const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => () => {}),
}));
vi.mock('@app/features/dictation/browser/local-transcribe', () => ({
  localReadiness: vi.fn(async () => 'unavailable'),
  prepareLocalModel: vi.fn(),
}));
const toastFailure = vi.hoisted(() => vi.fn());
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: toastFailure, success: vi.fn(), alert: vi.fn() },
}));

describe('VoiceSetting', () => {
  beforeEach(() => {
    platform.mac = true;
    setHoldToTalkKey('');
    setPasteIntoOtherApps(false);
    invoke.mockClear();
    toastFailure.mockClear();
  });
  afterEach(() => {
    setHoldToTalkKey('');
    setPasteIntoOtherApps(false);
  });

  it('keeps dictating into other apps off and disabled until a key is chosen', () => {
    render(() => <VoiceSetting />);
    const toggle = screen.getByRole('switch', {
      name: 'Dictate into other apps',
    });
    expect(
      toggle.hasAttribute('disabled') || toggle.ariaDisabled === 'true'
    ).toBe(true);
    expect(pasteIntoOtherApps()).toBe(false);
  });

  it('turns dictating into other apps on once a key is set', () => {
    setHoldToTalkKey('Control+Alt+Space');
    render(() => <VoiceSetting />);
    const toggle = screen.getByRole('switch', {
      name: 'Dictate into other apps',
    });
    fireEvent.click(toggle);
    expect(pasteIntoOtherApps()).toBe(true);
  });

  it('shows the desktop-only controls only on the Mac app', () => {
    platform.mac = false;
    render(() => <VoiceSetting />);
    expect(screen.queryByLabelText('Hold-to-talk key')).toBeNull();
    expect(
      screen.queryByRole('switch', { name: 'Dictate into other apps' })
    ).toBeNull();
  });

  it('turns the key off and says so when the key is taken', async () => {
    invoke.mockRejectedValueOnce(new Error('in use'));
    render(() => <VoiceSetting />);
    fireEvent.change(screen.getByLabelText('Hold-to-talk key'), {
      target: { value: 'Alt+F5' },
    });
    await vi.waitFor(() => expect(toastFailure).toHaveBeenCalled());
    expect(holdToTalkKey()).toBe('');
  });
});
