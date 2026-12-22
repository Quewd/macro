import { restingKeyboardGap } from '@core/mobile/virtualKeyboard';
import { createRoot } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@core/mobile/isMobileWeb', () => ({ isMobileWeb: () => true }));
vi.mock('@core/mobile/isNativeMobilePlatform', () => ({
  isNativeMobilePlatform: () => false,
}));
vi.mock('@core/util/platform', () => ({ isPlatform: () => false }));
vi.mock('@solid-primitives/platform', () => ({ isIOS: true }));

import { useAppSquishHandlers } from './useAppSquishHandlers';

/** Eric's iPhone: 956px page, 62px status bar, 336px keyboard. */
const PAGE = 956;
const STATUS_BAR = 62;
const KEYBOARD = 336;

describe('an installed iPhone app after typing', () => {
  let viewport: EventTarget & { height: number; offsetTop: number };
  let dispose: () => void;
  const dvh = () => document.documentElement.style.getPropertyValue('--dvh');
  const setViewport = (height: number) => {
    viewport.height = height;
    viewport.dispatchEvent(new Event('resize'));
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    viewport = Object.assign(new EventTarget(), {
      height: PAGE,
      offsetTop: 0,
    });
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerHeight', PAGE);
    vi.stubGlobal('scrollTo', vi.fn());
    dispose = createRoot((d) => {
      useAppSquishHandlers();
      return d;
    });
    await vi.advanceTimersByTimeAsync(0);
  });
  afterEach(() => {
    dispose();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('fills the page again when the keyboard closes a status bar short', async () => {
    expect(dvh()).toBe('1dvh');
    const field = document.createElement('textarea');
    document.body.append(field);
    field.focus();
    setViewport(PAGE - STATUS_BAR - KEYBOARD);
    expect(Number.parseFloat(dvh()) * 100).toBeLessThan(PAGE - KEYBOARD + 1);

    field.blur();
    setViewport(PAGE - STATUS_BAR);
    await vi.advanceTimersByTimeAsync(1200);

    expect(restingKeyboardGap()).toBe(STATUS_BAR);
    expect(Number.parseFloat(dvh()) * 100).toBeCloseTo(PAGE, 1);
  });

  it('leaves the height to the browser when there is no gap', async () => {
    setViewport(PAGE);
    await vi.advanceTimersByTimeAsync(1200);
    expect(dvh()).toBe('1dvh');
  });
});
