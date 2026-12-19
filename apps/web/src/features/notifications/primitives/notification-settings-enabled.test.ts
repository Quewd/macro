import { describe, expect, it } from 'vitest';
import { notificationSettingsEnabled } from './notification-settings-enabled';

describe('notificationSettingsEnabled', () => {
  it('asks for notification settings only for a signed-in viewer', () => {
    expect(notificationSettingsEnabled(true, true)).toBe(true);
  });

  it('never asks for a guest or before sign-in is known', () => {
    expect(notificationSettingsEnabled(true, false)).toBe(false);
    expect(notificationSettingsEnabled(true, undefined)).toBe(false);
  });

  it('stays off while the feature is off', () => {
    expect(notificationSettingsEnabled(false, true)).toBe(false);
  });
});
