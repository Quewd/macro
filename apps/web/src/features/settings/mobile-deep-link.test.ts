import type { SettingsTab } from '@core/constant/SettingsState';
import { createRoot, createSignal } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import {
  mobileDeepLinkPage,
  openWhenPermissionsKnown,
} from './mobile-deep-link';

const phone = (tab: SettingsTab) => tab !== 'Shortcuts' && tab !== 'Downloads';

describe('mobileDeepLinkPage', () => {
  it('opens the linked section when phones have it', () => {
    expect(mobileDeepLinkPage('appearance', phone)).toBe('Appearance');
    expect(mobileDeepLinkPage('integrations', phone)).toBe('Connected');
  });

  it('opens the settings list, not a dead end, for a section phones lack', () => {
    expect(mobileDeepLinkPage('shortcuts', phone)).toBeUndefined();
    expect(mobileDeepLinkPage('downloads', phone)).toBeUndefined();
  });

  it('opens Account for a bare or unknown link', () => {
    expect(mobileDeepLinkPage(undefined, phone)).toBe('Account');
    expect(mobileDeepLinkPage('nope', phone)).toBe('Account');
  });
});

describe('openWhenPermissionsKnown', () => {
  it('waits for permissions, then opens the link exactly once', () => {
    const [known, setKnown] = createSignal(false);
    const open = vi.fn();
    const dispose = createRoot((dispose) => {
      openWhenPermissionsKnown(known, open);
      return dispose;
    });
    // An admin's Machines link resolved now would fall back to the list.
    expect(open).not.toHaveBeenCalled();
    setKnown(true);
    expect(open).toHaveBeenCalledOnce();
    setKnown(false);
    setKnown(true);
    expect(open).toHaveBeenCalledOnce();
    dispose();
  });
});
