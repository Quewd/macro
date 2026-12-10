import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type FullscreenSource, watchFullscreen } from './window-fullscreen';

/** A window whose full-screen answers arrive when the test says. */
function fakeWindow() {
  const replies: Array<(fullscreen: boolean) => void> = [];
  let resized: (() => void) | undefined;
  const unlisten = vi.fn();
  const source: FullscreenSource = {
    isFullscreen: () => new Promise((resolve) => replies.push(resolve)),
    onResized: (handler) => {
      resized = handler;
      return Promise.resolve(unlisten);
    },
  };
  return { source, replies, resize: () => resized?.(), unlisten };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('following the window into full screen', () => {
  const frames: Array<() => void> = [];
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    frames.push(run);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames[id - 1] = () => {};
  });
  const nextFrame = () => frames.splice(0).forEach((run) => run());

  afterEach(() => {
    frames.length = 0;
  });

  it('reports entering and leaving full screen', async () => {
    const window = fakeWindow();
    const seen: boolean[] = [];
    const dispose = createRoot((dispose) => {
      watchFullscreen(window.source, (fullscreen) => seen.push(fullscreen));
      return dispose;
    });
    window.replies.shift()!(false);
    await flush();
    window.resize();
    nextFrame();
    window.replies.shift()!(true);
    await flush();
    window.resize();
    nextFrame();
    window.replies.shift()!(false);
    await flush();
    expect(seen).toEqual([false, true, false]);
    dispose();
  });

  it('ignores a late answer that a newer one has overtaken', async () => {
    const window = fakeWindow();
    const seen: boolean[] = [];
    const dispose = createRoot((dispose) => {
      watchFullscreen(window.source, (fullscreen) => seen.push(fullscreen));
      return dispose;
    });
    // Entering full screen: the first answer is slow, the newer one is fast.
    window.resize();
    nextFrame();
    const [stale, latest] = window.replies.splice(0);
    latest!(true);
    await flush();
    stale!(false);
    await flush();
    expect(seen).toEqual([true]);
    dispose();
  });

  it('asks once a frame however many resize events arrive', () => {
    const window = fakeWindow();
    const dispose = createRoot((dispose) => {
      watchFullscreen(window.source, () => {});
      return dispose;
    });
    for (let i = 0; i < 20; i++) window.resize();
    nextFrame();
    // The first answer on mount, then one for the whole burst.
    expect(window.replies).toHaveLength(2);
    dispose();
  });

  it('stops listening when the title bar goes away', async () => {
    const window = fakeWindow();
    const dispose = createRoot((dispose) => {
      watchFullscreen(window.source, () => {});
      return dispose;
    });
    dispose();
    await flush();
    expect(window.unlisten).toHaveBeenCalled();
  });
});
