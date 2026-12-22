import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IQ_KINDS, mountIQ } from './quewd-iq';

/** A 2D context that draws nothing and counts every frame's clear. */
function fakeContext(frames: { count: number }) {
  const gradient = { addColorStop: () => {} };
  return new Proxy(
    {},
    {
      get: (_, key) => {
        if (key === 'clearRect') return () => frames.count++;
        if (typeof key === 'string' && key.startsWith('create'))
          return () => gradient;
        return () => {};
      },
      set: () => true,
    }
  );
}

let frames: { count: number };
let queue: FrameRequestCallback[];

/** Run the frames the page asked for, `n` times over. */
function tick(n: number) {
  for (let i = 0; i < n; i++) {
    const due = queue;
    queue = [];
    for (const callback of due) callback(performance.now());
  }
}

beforeEach(() => {
  frames = { count: 0 };
  queue = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queue.push(callback);
    return queue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => fakeContext(frames) as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(96);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(96);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function host() {
  const el = document.createElement('div');
  document.body.append(el);
  return el;
}

it('draws every kind', () => {
  for (const kind of IQ_KINDS) {
    const el = host();
    mountIQ(el, kind);
    expect(el.querySelector('canvas, svg')).not.toBeNull();
  }
});

it('stops drawing once destroyed', () => {
  const iq = mountIQ(host(), 'core');
  tick(3);
  expect(frames.count).toBe(3);
  iq.destroy();
  tick(3);
  expect(frames.count).toBe(3);
  expect(queue).toHaveLength(0);
});

it('a still character draws one frame, and again on a new state', () => {
  const el = host();
  const iq = mountIQ(el, 'waves', { still: true });
  tick(5);
  expect(frames.count).toBe(1);
  iq.setState('talk');
  tick(5);
  expect(frames.count).toBe(2);
  expect(el.classList.contains('talk')).toBe(true);
  iq.destroy();
});

it('keeps each character’s state its own', () => {
  const a = host();
  const b = host();
  const first = mountIQ(a, 'floater-3d');
  mountIQ(b, 'floater-flat');
  first.setState('listen');
  expect(a.classList.contains('listen')).toBe(true);
  expect(b.classList.contains('listen')).toBe(false);
});

/** A resize observer the test fires by hand. */
function stubResizeObserver() {
  const watchers: (() => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        watchers.push(callback);
      }
      observe() {}
      disconnect() {}
    }
  );
  return () => {
    for (const watcher of watchers) watcher();
  };
}

it('waits without drawing while the character has no size, then draws once it has one', () => {
  const resize = stubResizeObserver();
  const width = vi
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockReturnValue(0);
  mountIQ(host(), 'waves', { still: true });
  tick(5);
  expect(frames.count).toBe(0);
  expect(queue).toHaveLength(0);
  width.mockReturnValue(96);
  resize();
  tick(5);
  expect(frames.count).toBe(1);
});

it('starts moving again when its page is put back', () => {
  const resize = stubResizeObserver();
  const el = host();
  mountIQ(el, 'core');
  tick(2);
  el.remove();
  tick(2);
  expect(queue).toHaveLength(0);
  const drawn = frames.count;
  document.body.append(el);
  resize();
  tick(3);
  expect(frames.count).toBe(drawn + 3);
});

it('pauses while scrolled out of view and moves again when back', () => {
  let see: (entries: { isIntersecting: boolean }[]) => void = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof see) {
        see = callback;
      }
      observe() {}
      disconnect() {}
    }
  );
  mountIQ(host(), 'liquid');
  tick(2);
  see([{ isIntersecting: false }]);
  tick(2);
  const drawn = frames.count;
  tick(3);
  expect(frames.count).toBe(drawn);
  expect(queue).toHaveLength(0);
  see([{ isIntersecting: true }]);
  tick(3);
  expect(frames.count).toBe(drawn + 3);
});

it('draws nothing under a character: no glowing shadow on the floor', () => {
  // Where each light is centred, as a share of the canvas height.
  const lights: number[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    function (this: HTMLCanvasElement) {
      const gradient = { addColorStop: () => {} };
      return new Proxy(
        {},
        {
          get: (_, key) => {
            if (key === 'createRadialGradient')
              return (_x: number, y: number) => {
                lights.push(y / this.height);
                return gradient;
              };
            if (typeof key === 'string' && key.startsWith('create'))
              return () => gradient;
            return () => {};
          },
          set: () => true,
        }
      ) as CanvasRenderingContext2D;
    } as unknown as typeof HTMLCanvasElement.prototype.getContext
  );
  for (const kind of IQ_KINDS) {
    const el = host();
    mountIQ(el, kind, { still: true });
    tick(1);
    // An SVG character keeps only a dark shadow, never a coloured one.
    for (const shadow of el.querySelectorAll('.b-sh'))
      expect(shadow.getAttribute('fill'), kind).toBe('#000');
  }
  expect(lights.length).toBeGreaterThan(0);
  // The bodies reach 0.8 of the way down at most; the old floor glow sat at 0.86.
  expect(Math.max(...lights)).toBeLessThan(0.8);
});
