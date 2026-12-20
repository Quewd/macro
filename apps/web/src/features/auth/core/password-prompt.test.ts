import { describe, expect, test } from 'vitest';
import {
  dismissPasswordPrompt,
  forgetPasswordPrompt,
  passwordPromptDismissed,
  passwordPromptToShow,
  rememberPasswordPrompt,
  takePasswordPrompt,
} from './password-prompt';

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      void data.set(key, value);
    },
    removeItem: (key: string) => {
      void data.delete(key);
    },
  };
}

describe('the remembered prompt', () => {
  test('is read once and then gone', () => {
    const store = memory();
    rememberPasswordPrompt('offer', store);
    expect(takePasswordPrompt(store)).toBe('offer');
    expect(takePasswordPrompt(store)).toBeUndefined();
  });

  test('a reset is not downgraded to an offer by the code sign-in that follows', () => {
    const store = memory();
    rememberPasswordPrompt('reset', store);
    rememberPasswordPrompt('offer', store);
    expect(takePasswordPrompt(store)).toBe('reset');
  });

  test('forgetting drops it', () => {
    const store = memory();
    rememberPasswordPrompt('reset', store);
    forgetPasswordPrompt(store);
    expect(takePasswordPrompt(store)).toBeUndefined();
  });

  test('ignores values it did not write', () => {
    const store = memory();
    store.setItem('quewd.password-prompt', 'something-else');
    expect(takePasswordPrompt(store)).toBeUndefined();
  });
});

describe('dismissal', () => {
  test('not now sticks', () => {
    const store = memory();
    expect(passwordPromptDismissed(store)).toBe(false);
    dismissPasswordPrompt(store);
    expect(passwordPromptDismissed(store)).toBe(true);
  });
});

describe('what to show', () => {
  test('a reset always asks for the new password', () => {
    expect(
      passwordPromptToShow({
        intent: 'reset',
        hasPassword: true,
        dismissed: true,
      })
    ).toBe('reset');
  });

  test('an offer is for an account with no password that has not said no', () => {
    expect(
      passwordPromptToShow({
        intent: 'offer',
        hasPassword: false,
        dismissed: false,
      })
    ).toBe('offer');
  });

  test.each([
    ['has a password', { hasPassword: true, dismissed: false }],
    ['said not now', { hasPassword: false, dismissed: true }],
    ['not known yet', { hasPassword: undefined, dismissed: false }],
  ])('no offer when the person %s', (_name, rest) => {
    expect(passwordPromptToShow({ intent: 'offer', ...rest })).toBe('none');
  });

  test('nothing remembered shows nothing', () => {
    expect(
      passwordPromptToShow({
        intent: undefined,
        hasPassword: false,
        dismissed: false,
      })
    ).toBe('none');
  });
});
