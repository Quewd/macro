import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  consumeHomeComposerFocus,
  homeComposerFocusRequested,
  requestHomeComposerFocus,
} from './composer-focus-request';

describe('home composer focus request', () => {
  afterEach(() => {
    vi.useRealTimers();
    consumeHomeComposerFocus();
  });

  it('is answered once', () => {
    expect(homeComposerFocusRequested()).toBe(false);
    requestHomeComposerFocus();
    expect(homeComposerFocusRequested()).toBe(true);
    expect(consumeHomeComposerFocus()).toBe(true);
    expect(homeComposerFocusRequested()).toBe(false);
    expect(consumeHomeComposerFocus()).toBe(false);
  });

  it('expires so a failed navigation does not steal focus later', () => {
    vi.useFakeTimers();
    requestHomeComposerFocus();
    vi.advanceTimersByTime(5000);
    expect(homeComposerFocusRequested()).toBe(false);
  });
});
