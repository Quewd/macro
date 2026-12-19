import type { SettingsTab } from '@core/constant/SettingsState';
import { describe, expect, it } from 'vitest';
import { mobileDeepLinkPage } from './mobile-deep-link';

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
