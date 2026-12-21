import { describe, expect, it } from 'vitest';
import { settingsSheetAddress } from './mobile-settings-address';

describe('phone settings address', () => {
  it('is the open page’s own settings link', () => {
    expect(settingsSheetAddress('/app', 'Account')).toBe(
      '/app/settings/account'
    );
    expect(settingsSheetAddress('/app', 'Team Members')).toBe(
      '/app/settings/team-members'
    );
  });

  it('is the settings list on the index, and works without a base', () => {
    expect(settingsSheetAddress('/app', undefined)).toBe('/app/settings');
    expect(settingsSheetAddress('/', 'Billing')).toBe('/settings/billing');
  });
});
