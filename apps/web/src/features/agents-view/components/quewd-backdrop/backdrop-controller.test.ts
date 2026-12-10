import { describe, expect, it } from 'vitest';
import { type BackdropEnv, createBackdrop } from './backdrop-controller';

type Ctx = {
  fills: number;
  clears: number;
  fillStyle: string;
  setTransform: () => void;
  clearRect: () => void;
  beginPath: () => void;
  rect: () => void;
  fill: () => void;
};

function rig(
  opts: { reduced?: boolean; hidden?: boolean; light?: boolean } = {}
) {
  const state = { ...opts, t: 0 };
  const frames: ((now: number) => void)[] = [];
  let cancelled = 0;
  const ctx: Ctx = {
    fills: 0,
    clears: 0,
    fillStyle: '',
    setTransform() {},
    clearRect() {
      ctx.clears += 1;
    },
    beginPath() {},
    rect() {},
    fill() {
      ctx.fills += 1;
    },
  };
  const env: BackdropEnv = {
    requestFrame: (cb) => frames.push(cb),
    cancelFrame: () => {
      cancelled += 1;
      frames.length = 0;
    },
    now: () => state.t,
    prefersReducedMotion: () => Boolean(state.reduced),
    tabHidden: () => Boolean(state.hidden),
    lightTheme: () => Boolean(state.light),
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const backdrop = createBackdrop(canvas, env);
  const step = (ms: number) => {
    state.t += ms;
    const cb = frames.shift();
    cb?.(state.t);
  };
  return {
    backdrop,
    ctx,
    state,
    frames,
    step,
    cancelled: () => cancelled,
    canvas,
  };
}

describe('createBackdrop', () => {
  it('sizes the canvas for the device pixel ratio and starts the loop', () => {
    const r = rig();
    r.backdrop.resize(300, 200, 2);
    expect(r.canvas.width).toBe(600);
    expect(r.canvas.height).toBe(400);
    expect(r.backdrop.isRunning()).toBe(true);
    expect(r.frames.length).toBe(1);
  });

  it('paints at most about 30 frames a second', () => {
    const r = rig();
    r.backdrop.resize(300, 200, 1);
    r.step(16);
    const first = r.ctx.clears;
    r.step(16);
    expect(r.ctx.clears).toBe(first);
    r.step(100);
    expect(r.ctx.clears).toBe(first + 1);
  });

  it('stops requesting frames while the tab is hidden and resumes when it shows', () => {
    const r = rig();
    r.backdrop.resize(300, 200, 1);
    r.state.hidden = true;
    r.backdrop.refresh();
    expect(r.backdrop.isRunning()).toBe(false);
    expect(r.frames.length).toBe(0);
    r.state.hidden = false;
    r.backdrop.refresh();
    expect(r.backdrop.isRunning()).toBe(true);
    expect(r.frames.length).toBe(1);
  });

  it('paints one still frame and never loops under reduced motion', () => {
    const r = rig({ reduced: true });
    r.backdrop.resize(300, 200, 1);
    expect(r.backdrop.isRunning()).toBe(false);
    expect(r.frames.length).toBe(0);
    expect(r.ctx.fills).toBeGreaterThan(0);
    const before = r.ctx.clears;
    r.backdrop.addRipple({ left: 0, top: 0, right: 10, bottom: 10 });
    expect(r.ctx.clears).toBe(before);
  });

  it('paints nothing in the light theme', () => {
    const r = rig({ light: true });
    r.backdrop.resize(300, 200, 1);
    expect(r.backdrop.isRunning()).toBe(false);
    expect(r.ctx.fills).toBe(0);
  });

  it('keeps painting while a ripple is alive and goes quiet between field updates after it ends', () => {
    const r = rig();
    r.backdrop.resize(300, 200, 1);
    r.step(40);
    r.backdrop.addRipple({ left: 100, top: 80, right: 160, bottom: 110 });
    const a = r.ctx.clears;
    r.step(34);
    r.step(34);
    expect(r.ctx.clears).toBeGreaterThan(a);
    for (let i = 0; i < 40; i++) r.step(34); // past the 900 ms ripple
    const settled = r.ctx.clears;
    r.step(34);
    r.step(34);
    // between 100 ms field updates nothing is redrawn
    expect(r.ctx.clears).toBeLessThanOrEqual(settled + 1);
  });

  it('eases the glow in and back out as the pointer arrives and leaves', () => {
    const r = rig();
    r.backdrop.resize(300, 200, 1);
    r.step(40);
    r.backdrop.setPointer({ x: 150, y: 100 });
    const fillsBefore = r.ctx.fills;
    for (let i = 0; i < 12; i++) r.step(34);
    expect(r.ctx.fills).toBeGreaterThan(fillsBefore);
    r.backdrop.setPointer(null);
    for (let i = 0; i < 20; i++) r.step(34);
    expect(r.backdrop.isRunning()).toBe(true);
  });

  it('dispose stops the loop', () => {
    const r = rig();
    r.backdrop.resize(300, 200, 1);
    r.backdrop.dispose();
    expect(r.backdrop.isRunning()).toBe(false);
    expect(r.frames.length).toBe(0);
  });
});
