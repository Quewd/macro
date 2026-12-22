/**
 * iQ's characters, ported from Eric's `quewd-iq.js` (8 drawings x 4 states).
 * The drawing code is his, unchanged; what differs is the wiring: no window
 * global, every mount keeps its own state, and every mount's animation loop
 * stops when it is destroyed. His SVG floaters and style live beside this
 * file as they were drawn (`iq-*.svg`, `iq.css`); the canvas ones are below. `still` draws one frame and holds it (for
 * people who ask for reduced motion).
 */

import CSS from './iq.css?raw';
import DEFS from './iq-defs.svg?raw';
import FLOATER_3D from './iq-floater-3d.svg?raw';
import FLOATER_COMIC from './iq-floater-comic.svg?raw';
import FLOATER_FLAT from './iq-floater-flat.svg?raw';
import FLOATER_GLASS from './iq-floater-glass.svg?raw';

export const IQ_KINDS = [
  'waves',
  'core',
  'sand',
  'liquid',
  'floater-3d',
  'floater-glass',
  'floater-flat',
  'floater-comic',
] as const;
export type IQKind = (typeof IQ_KINDS)[number];

export const IQ_STATES = ['idle', 'listen', 'type', 'talk'] as const;
export type IQState = (typeof IQ_STATES)[number];

/** One mounted character: its state, its loop, and how to wake it. */
type Live = {
  s: IQState;
  still: boolean;
  stopped: boolean;
  frame: number;
  /** Draw again now (a still character redraws on a state change). */
  kick: () => void;
  /** Wakes the loop when the canvas gets a size again (shown, re-attached). */
  watch?: ResizeObserver;
  /** Pauses the loop while the canvas is scrolled out of view. */
  sight?: IntersectionObserver;
  /** False while `sight` says the canvas is out of view. */
  inView: boolean;
};

/** Eased state for the canvas drawings, as Eric's `stEase` keeps it. */
type Ease = {
  talk: number;
  ls: number;
  ty: number;
  lv: number;
  pl: number;
  px: number;
  py: number;
};

type Ctx = CanvasRenderingContext2D;

let uid = 0;

function hsh(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5;
  return x - Math.floor(x);
}

/** A built-in speech rhythm, 0..1: talk/type motion is simulated. */
function speech(t: number) {
  const a =
      0.5 + 0.5 * Math.sin(t * 9.3) * Math.sin(t * 3.7 + Math.sin(t * 1.3) * 2),
    g = hsh(Math.floor(t * 2.2)) > 0.22 ? 1 : 0.15;
  return Math.max(0, a) * g;
}

function typing(t: number) {
  const k = Math.floor(t * 7.5),
    f = t * 7.5 - k;
  return hsh(k) > 0.35 ? Math.exp(-f * 5) : 0;
}

/** Ease toward the state; a still character goes there at once. */
function stEase(st: Ease, t: number, live: Live) {
  const k = live.still ? 1 : 0.05;
  st.talk += ((live.s === 'talk' ? 1 : 0) - st.talk) * k;
  st.ls += ((live.s === 'listen' ? 1 : 0) - st.ls) * k;
  st.ty += ((live.s === 'type' ? 1 : 0) - st.ty) * k;
  st.lv =
    st.talk * (0.25 + 0.75 * speech(t)) +
    st.ty * typing(t) * 0.75 +
    st.ls * 0.12 * (0.5 + 0.5 * Math.sin(t * 1.6));
}

const newEase = (): Ease => ({
  talk: 0,
  ls: 0,
  ty: 0,
  lv: 0,
  pl: 0,
  px: 0,
  py: 0,
});

/**
 * Run `draw` every frame on `c` until the mount stops. A still mount draws
 * once (again on `kick`). While `c` is off the page, has no size (`draw`
 * returns false) or is scrolled out of view, nothing runs; a resize or
 * intersection observer starts it again. Without them, it tries again next
 * frame.
 */
function loop(
  c: HTMLCanvasElement,
  live: Live,
  draw: (now: number) => boolean
) {
  const fr = (now: number) => {
    if (live.stopped || !live.inView) return;
    const drawn = c.isConnected && draw(now);
    if (!drawn && live.watch) return;
    if (!live.still || !drawn) live.frame = requestAnimationFrame(fr);
  };
  live.kick = () => {
    if (live.stopped) return;
    cancelAnimationFrame(live.frame);
    live.frame = requestAnimationFrame(fr);
  };
  if (typeof ResizeObserver !== 'undefined') {
    live.watch = new ResizeObserver(() => live.kick());
    live.watch.observe(c);
  }
  if (typeof IntersectionObserver !== 'undefined') {
    live.sight = new IntersectionObserver((entries) => {
      const seen = entries.some((entry) => entry.isIntersecting);
      if (seen === live.inView) return;
      live.inView = seen;
      if (seen) live.kick();
    });
    live.sight.observe(c);
  }
  live.frame = requestAnimationFrame(fr);
}

function canvasIn(host: HTMLElement) {
  const c = document.createElement('canvas');
  host.appendChild(c);
  const x = c.getContext('2d');
  return { c, x };
}

/** Keep the backing store at the drawn size; false while it has none. */
function fit(c: HTMLCanvasElement, dpr: number) {
  const w = c.clientWidth,
    h = c.clientHeight;
  if (!w) return false;
  if (c.width !== Math.round(w * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  return true;
}

const ratio = () => Math.min(2, devicePixelRatio || 1);

function orb(host: HTMLElement, live: Live) {
  const { c, x } = canvasIn(host);
  if (!x) return;
  const t0 = performance.now(),
    dpr = ratio(),
    ost = newEase();
  let lv = 0;
  const B = [
    { c: '25,194,255', r: 0.62, a: 0.75, sx: 0.9, sy: 1.3, ph: 0 },
    { c: '7,104,217', r: 0.72, a: 0.8, sx: 1.4, sy: 0.8, ph: 2 },
    { c: '140,230,255', r: 0.42, a: 0.6, sx: 1.1, sy: 1.7, ph: 4 },
    { c: '47,210,248', r: 0.5, a: 0.55, sx: 0.7, sy: 2.2, ph: 3 },
  ];
  const W = [
    { f: 1.6, s: 2.1, a: 1, w: 0.022, c: '255,255,255', o: 0.95 },
    { f: 2.3, s: -2.8, a: 0.75, w: 0.018, c: '127,224,255', o: 0.85 },
    { f: 3.1, s: 3.6, a: 0.55, w: 0.014, c: '25,194,255', o: 0.9 },
    { f: 1.1, s: -1.4, a: 0.6, w: 0.03, c: '7,104,217', o: 0.7 },
    { f: 4.2, s: 4.4, a: 0.35, w: 0.01, c: '191,240,255', o: 0.8 },
  ];
  loop(c, live, (now) => {
    if (!fit(c, dpr)) return false;
    const t = (now - t0) / 1000;
    stEase(ost, t, live);
    lv = 0.4 + ost.lv * 0.9 - ost.ls * 0.25;
    const s = Math.min(c.width, c.height),
      R = s * 0.38 * (1 + 0.015 * Math.sin(t * 2)),
      cx = c.width / 2,
      cy = c.height / 2;
    x.clearRect(0, 0, c.width, c.height);
    const g = x.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * 1.6);
    g.addColorStop(0, `rgba(25,194,255,${0.25 + 0.2 * lv})`);
    g.addColorStop(1, 'rgba(25,194,255,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, R * 1.6, 0, 7);
    x.fill();
    x.save();
    x.beginPath();
    x.arc(cx, cy, R, 0, 7);
    x.clip();
    const bg = x.createRadialGradient(cx, cy + R * 0.3, 0, cx, cy, R);
    bg.addColorStop(0, 'rgb(10,47,112)');
    bg.addColorStop(1, 'rgb(2,7,19)');
    x.fillStyle = bg;
    x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = 'lighter';
    for (const b of B) {
      const px = cx + Math.sin(t * b.sx * 0.8 + b.ph) * R * 0.42,
        py = cy + Math.cos(t * b.sy * 0.6 + b.ph) * R * 0.42,
        rr = R * b.r * (1 + 0.15 * Math.sin(t * 1.3 + b.ph));
      const gg = x.createRadialGradient(px, py, 0, px, py, rr);
      gg.addColorStop(0, `rgba(${b.c},${b.a})`);
      gg.addColorStop(1, `rgba(${b.c},0)`);
      x.fillStyle = gg;
      x.beginPath();
      x.arc(px, py, rr, 0, 7);
      x.fill();
    }
    /* audio waves */
    const N = 90;
    W.forEach((v, k) => {
      const amp =
        R *
        0.55 *
        v.a *
        (0.35 + 0.65 * lv) *
        (1 + 0.35 * Math.sin(t * (1.7 + k * 0.6) + k));
      x.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * 2 - 1,
          env = (1 - u * u) ** 1.6,
          y =
            Math.sin(u * Math.PI * v.f + t * v.s) *
            Math.sin(u * Math.PI * v.f * 0.5 - t * v.s * 0.37 + k) *
            amp *
            env;
        const px = cx + u * R * 0.95,
          py = cy + y;
        if (i) x.lineTo(px, py);
        else x.moveTo(px, py);
      }
      x.strokeStyle = `rgba(${v.c},${v.o})`;
      x.lineWidth = Math.max(1, s * v.w);
      x.shadowColor = 'rgba(25,194,255,.9)';
      x.shadowBlur = s * 0.04;
      x.stroke();
    });
    x.shadowBlur = 0;
    const core = x.createRadialGradient(cx, cy, 0, cx, cy, R * 0.5);
    core.addColorStop(0, `rgba(255,255,255,${0.12 + 0.25 * lv})`);
    core.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = core;
    x.fillRect(cx - R, cy - R * 0.5, R * 2, R);
    x.globalCompositeOperation = 'source-over';
    const hl = x.createLinearGradient(0, cy - R, 0, cy);
    hl.addColorStop(0, 'rgba(255,255,255,.32)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = hl;
    x.beginPath();
    x.ellipse(cx, cy - R * 0.5, R * 0.68, R * 0.38, 0, 0, 7);
    x.fill();
    x.restore();
    x.lineWidth = Math.max(1, s * 0.006);
    x.strokeStyle = 'rgba(255,255,255,.3)';
    x.beginPath();
    x.arc(cx, cy, R - x.lineWidth / 2, 0, 7);
    x.stroke();
    return true;
  });
}

/** Draw one of the SVG floaters into `h`, its ids its own. */
function svgArt(h: HTMLElement, art: string) {
  h.innerHTML = art.trim().replaceAll('{{id}}', String(++uid));
}

/** The floating canvas characters: shadow on the floor, then `draw`. */
function cv(
  host: HTMLElement,
  live: Live,
  draw: (
    x: Ctx,
    t: number,
    cx: number,
    cy: number,
    R: number,
    s: number,
    st: Ease
  ) => void
) {
  const { c, x } = canvasIn(host);
  if (!x) return;
  const t0 = performance.now(),
    dpr = ratio(),
    st = newEase();
  loop(c, live, (now) => {
    if (!fit(c, dpr)) return false;
    const t = (now - t0) / 1000;
    stEase(st, t, live);
    x.clearRect(0, 0, c.width, c.height);
    const s = Math.min(c.width, c.height),
      bob = Math.sin(t * 1.96) * s * 0.035,
      cx = c.width / 2,
      cy = c.height * 0.46 + bob,
      R = s * 0.3;
    const sh = x.createRadialGradient(
      cx,
      c.height * 0.86,
      0,
      cx,
      c.height * 0.86,
      R
    );
    sh.addColorStop(0, `rgba(25,194,255,${0.3 - (bob / s) * 2})`);
    sh.addColorStop(1, 'rgba(25,194,255,0)');
    x.save();
    x.translate(cx, c.height * 0.86);
    x.scale(1 - (bob / s) * 1.5, 0.16);
    x.translate(-cx, -c.height * 0.86);
    x.fillStyle = sh;
    x.beginPath();
    x.arc(cx, c.height * 0.86, R, 0, 7);
    x.fill();
    x.restore();
    draw(x, t, cx, cy, R, s, st);
    return true;
  });
}

function sand(h: HTMLElement, live: Live) {
  const P: {
    th: number;
    ph: number;
    r: number;
    sp: number;
    sz: number;
    b: number;
  }[] = [];
  const n = 6500;
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1,
      a = Math.random() * 6.283,
      r = Math.cbrt(Math.random());
    P.push({
      th: a,
      ph: Math.acos(u),
      r,
      sp: 0.25 + Math.random() * 0.6,
      sz: 0.5 + Math.random() * 1.3,
      b: Math.random(),
    });
  }
  cv(h, live, (x, t, cx, cy, R, s, st) => {
    const g = x.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.5);
    g.addColorStop(0, 'rgba(25,194,255,.18)');
    g.addColorStop(1, 'rgba(25,194,255,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, R * 1.5, 0, 7);
    x.fill();
    const rot = t * 0.14;
    for (let i = 0; i < n; i++) {
      const p = P[i],
        th = p.th + t * p.sp * 0.25,
        swirl = Math.sin(t * 0.35 + p.ph * 3) * 0.25;
      const rr =
        p.r *
          (1 + st.lv * 0.16 * Math.sin(p.ph * 8 - t * 4)) *
          (1 - st.ls * 0.1 * (0.5 + 0.5 * Math.sin(t * 1.6))) +
        Math.sin(t * 0.6 + p.th * 2) * 0.03;
      const X = Math.sin(p.ph + swirl) * Math.cos(th + rot),
        Y = Math.cos(p.ph + swirl),
        Z = Math.sin(p.ph + swirl) * Math.sin(th + rot);
      let px = cx + X * rr * R * 1.12,
        py = cy + Y * rr * R * 1.1;
      const dep = (Z + 1) / 2;
      if (st.pl > 0.01) {
        const dx = st.px - px,
          dy = st.py - py,
          dd = Math.sqrt(dx * dx + dy * dy) + 1,
          k2 = st.pl * (0.35 + 0.4 * p.b) * Math.exp(-dd / (R * 0.9));
        px += dx * k2;
        py += dy * k2;
      }
      const a = Math.min(1, (0.45 + 0.75 * dep) * (0.75 + 0.4 * p.b)),
        l =
          p.b > 0.85 ? '255,255,255' : p.b > 0.4 ? '127,224,255' : '25,150,255';
      x.fillStyle = `rgba(${l},${a})`;
      // Ours: at avatar size a grain is at least one device pixel, or the
      // sphere would vanish into its glow.
      const z = Math.max(1, s * 0.0032 * p.sz * (0.6 + 0.6 * dep));
      x.fillRect(px - z / 2, py - z / 2, z, z);
    }
    x.globalCompositeOperation = 'lighter';
    const c2 = x.createRadialGradient(cx, cy, 0, cx, cy, R * 0.55);
    c2.addColorStop(0, `rgba(140,230,255,${0.15 + 0.25 * st.lv})`);
    c2.addColorStop(1, 'rgba(25,194,255,0)');
    x.fillStyle = c2;
    x.beginPath();
    x.arc(cx, cy, R * 0.6, 0, 7);
    x.fill();
    x.globalCompositeOperation = 'source-over';
  });
}

function liquid(h: HTMLElement, live: Live) {
  cv(h, live, (x, t, cx, cy, R0, s, st) => {
    const N = 120,
      pts: [number, number][] = [],
      amp = (0.05 + 0.08 * st.lv) * (1 - st.ls * 0.6);
    const R = R0 * (1 + st.ls * 0.04 * Math.sin(t * 1.6));
    const pa = Math.atan2(st.py - cy, st.px - cx);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 6.283,
        d =
          1 +
          amp *
            (Math.sin(a * 3 + t * 1.0) * 0.6 +
              Math.sin(a * 5 - t * 1.35) * 0.35 +
              Math.sin(a * 2 + t * 0.6) * 0.5) +
          0.03 * Math.sin(t * 1.0) * Math.sin(a * 2) +
          st.pl * 0.2 * Math.max(0, Math.cos(a - pa)) ** 4;
      pts.push([
        cx + Math.cos(a) * R * d,
        cy + Math.sin(a) * R * d * (1 - 0.04 * Math.sin(t * 3.92)),
      ]);
    }
    const path = () => {
      x.beginPath();
      for (let i = 0; i < N; i++) {
        const p = pts[i],
          q = pts[(i + 1) % N],
          mx = (p[0] + q[0]) / 2,
          my = (p[1] + q[1]) / 2;
        if (i) x.quadraticCurveTo(p[0], p[1], mx, my);
        else x.moveTo(mx, my);
      }
      x.closePath();
    };
    const gl = x.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * 1.6);
    gl.addColorStop(0, `rgba(25,194,255,${0.3 + 0.2 * st.lv})`);
    gl.addColorStop(1, 'rgba(25,194,255,0)');
    x.fillStyle = gl;
    x.beginPath();
    x.arc(cx, cy, R * 1.6, 0, 7);
    x.fill();
    path();
    const f = x.createRadialGradient(
      cx - R * 0.3,
      cy - R * 0.4,
      R * 0.05,
      cx,
      cy,
      R * 1.15
    );
    f.addColorStop(0, 'rgba(233,251,255,.55)');
    f.addColorStop(0.3, 'rgba(95,220,255,.18)');
    f.addColorStop(0.7, 'rgba(15,143,240,.14)');
    f.addColorStop(1, 'rgba(25,194,255,.45)');
    x.fillStyle = f;
    x.fill();
    x.save();
    path();
    x.clip();
    x.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      const bx = cx + Math.sin(t * (0.3 + k * 0.12) + k * 2) * R * 0.45,
        by = cy + Math.cos(t * (0.22 + k * 0.15) + k) * R * 0.4,
        br = R * (0.35 + 0.1 * k);
      const bg = x.createRadialGradient(bx, by, 0, bx, by, br);
      bg.addColorStop(0, 'rgba(127,224,255,.22)');
      bg.addColorStop(1, 'rgba(127,224,255,0)');
      x.fillStyle = bg;
      x.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
    }
    x.globalCompositeOperation = 'source-over';
    const rim = x.createRadialGradient(cx, cy, R * 0.75, cx, cy, R * 1.12);
    rim.addColorStop(0, 'rgba(127,224,255,0)');
    rim.addColorStop(0.85, 'rgba(127,224,255,.18)');
    rim.addColorStop(1, 'rgba(200,245,255,.7)');
    x.fillStyle = rim;
    x.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
    x.fillStyle = 'rgba(255,255,255,.85)';
    x.beginPath();
    x.ellipse(
      cx - R * 0.38 + Math.sin(t * 2.1) * R * 0.03,
      cy - R * 0.48,
      R * 0.28,
      R * 0.12,
      -0.6,
      0,
      7
    );
    x.fill();
    x.fillStyle = 'rgba(255,255,255,.5)';
    x.beginPath();
    x.arc(cx + R * 0.42, cy + R * 0.45, R * 0.06, 0, 7);
    x.fill();
    x.restore();
    path();
    x.lineWidth = Math.max(1, s * 0.006);
    x.strokeStyle = 'rgba(200,245,255,.55)';
    x.stroke();
  });
}

function core(h: HTMLElement, live: Live) {
  const N = 11,
    T: { a: number; base: number; p: number; sp: number; w: number }[] = [];
  for (let k = 0; k < N; k++) {
    const a = (k / N) * 6.283 + Math.random() * 0.4;
    T.push({
      a,
      base: a,
      p: Math.random() * 100,
      sp: (0.05 + Math.random() * 0.08) * (Math.random() < 0.5 ? -1 : 1),
      w: 0.006 + Math.random() * 0.006,
    });
  }
  let last = 0;
  cv(h, live, (x, t, cx, cy, R0, s, st) => {
    const R = R0 * 1.12;
    const dt = Math.min(0.05, t - last || 0.016);
    last = t;
    const L = 0.5 + 0.6 * st.lv - 0.15 * st.ls;
    const pa = st.ls > 0.5 ? -Math.PI / 2 : null;
    T.forEach((f, k) => {
      let want: number;
      if (pa !== null && k % 2 === 0) {
        const spread = (k / (N - 1) - 0.5) * 0.5;
        want = pa + spread;
      } else {
        f.base += f.sp * dt;
        want = f.base + Math.sin(t * 0.23 + f.p) * 0.5;
      }
      const d = Math.atan2(Math.sin(want - f.a), Math.cos(want - f.a));
      // A still core goes straight to where it is reaching.
      f.a += live.still ? d : d * Math.min(1, dt * (pa !== null ? 1.6 : 0.7));
    });
    const g = x.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.6);
    g.addColorStop(0, `rgba(25,194,255,${0.2 + 0.22 * st.lv})`);
    g.addColorStop(1, 'rgba(25,194,255,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, R * 1.6, 0, 7);
    x.fill();
    x.save();
    x.beginPath();
    x.arc(cx, cy, R, 0, 7);
    x.clip();
    const gi = x.createRadialGradient(cx - R * 0.2, cy - R * 0.3, 0, cx, cy, R);
    gi.addColorStop(0, 'rgba(190,240,255,.12)');
    gi.addColorStop(0.7, 'rgba(40,120,220,.10)');
    gi.addColorStop(1, 'rgba(150,225,255,.22)');
    x.fillStyle = gi;
    x.fillRect(cx - R, cy - R, R * 2, R * 2);
    x.globalCompositeOperation = 'lighter';
    for (const f of T) {
      const ex = cx + Math.cos(f.a) * R * 0.97,
        ey = cy + Math.sin(f.a) * R * 0.97;
      for (let pass = 0; pass < 2; pass++) {
        x.beginPath();
        x.moveTo(cx, cy);
        const M = 26;
        for (let i = 1; i <= M; i++) {
          const u = i / M,
            bx = cx + (ex - cx) * u,
            by = cy + (ey - cy) * u,
            nx = -(ey - cy) / R,
            ny = (ex - cx) / R,
            env = Math.sin(u * Math.PI),
            off =
              (Math.sin(u * 5.2 + t * 0.9 + f.p) * 0.11 +
                Math.sin(u * 11.3 - t * 1.4 + f.p * 2) * 0.04 +
                (pass ? Math.sin(u * 17 + t * 2.1 + f.p) * 0.02 : 0)) *
              R *
              env;
          x.lineTo(bx + nx * off, by + ny * off);
        }
        x.strokeStyle = pass
          ? `rgba(235,250,255,${0.75 * L})`
          : `rgba(25,194,255,${0.55 * L})`;
        x.lineWidth = Math.max(1, s * (pass ? f.w * 0.6 : f.w * 2.4));
        x.shadowColor = 'rgba(25,194,255,1)';
        x.shadowBlur = s * (pass ? 0.02 : 0.05);
        x.stroke();
      }
      const hg = x.createRadialGradient(ex, ey, 0, ex, ey, R * 0.16);
      hg.addColorStop(0, `rgba(190,240,255,${0.55 * L})`);
      hg.addColorStop(1, 'rgba(25,194,255,0)');
      x.shadowBlur = 0;
      x.fillStyle = hg;
      x.beginPath();
      x.arc(ex, ey, R * 0.16, 0, 7);
      x.fill();
    }
    const cg = x.createRadialGradient(cx, cy, 0, cx, cy, R * 0.28);
    cg.addColorStop(0, 'rgba(255,255,255,0.95)');
    cg.addColorStop(0.3, 'rgba(127,224,255,.7)');
    cg.addColorStop(1, 'rgba(25,194,255,0)');
    x.fillStyle = cg;
    x.beginPath();
    x.arc(cx, cy, R * 0.28 * (1 + 0.06 * Math.sin(t * 1.3)), 0, 7);
    x.fill();
    x.globalCompositeOperation = 'source-over';
    x.shadowBlur = 0;
    const rim = x.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    rim.addColorStop(0, 'rgba(170,235,255,0)');
    rim.addColorStop(0.88, 'rgba(170,235,255,.16)');
    rim.addColorStop(1, 'rgba(220,248,255,.7)');
    x.fillStyle = rim;
    x.fillRect(cx - R, cy - R, R * 2, R * 2);
    const hl = x.createLinearGradient(0, cy - R, 0, cy - R * 0.2);
    hl.addColorStop(0, 'rgba(255,255,255,.4)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = hl;
    x.beginPath();
    x.ellipse(cx, cy - R * 0.55, R * 0.62, R * 0.32, 0, 0, 7);
    x.fill();
    x.restore();
    x.lineWidth = Math.max(1, s * 0.006);
    x.strokeStyle = 'rgba(210,245,255,.6)';
    x.beginPath();
    x.arc(cx, cy, R, 0, 7);
    x.stroke();
  });
}

/** The comic floater sits in its own panel, filling the host. */
function comic(h: HTMLElement) {
  h.style.position = 'relative';
  h.style.overflow = 'hidden';
  svgArt(h, FLOATER_COMIC);
}

/** The shared style and SVG parts, put in the page once. */
function ensure() {
  if (document.getElementById('qiq-style')) return;
  const st = document.createElement('style');
  st.id = 'qiq-style';
  st.textContent = CSS;
  document.head.appendChild(st);
  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('width', '0');
  sv.setAttribute('height', '0');
  sv.setAttribute('aria-hidden', 'true');
  sv.style.position = 'absolute';
  sv.innerHTML = DEFS.trim();
  document.body.appendChild(sv);
}

const KINDS: Record<IQKind, (host: HTMLElement, live: Live) => void> = {
  waves: orb,
  core,
  sand,
  liquid,
  'floater-3d': (h) => svgArt(h, FLOATER_3D),
  'floater-glass': (h) => svgArt(h, FLOATER_GLASS),
  'floater-flat': (h) => svgArt(h, FLOATER_FLAT),
  'floater-comic': (h) => comic(h),
};

export type IQHandle = {
  setState: (state: IQState) => void;
  destroy: () => void;
};

function cls(el: HTMLElement, live: Live) {
  el.classList.remove('talk', 'listen', 'type');
  if (live.s !== 'idle') el.classList.add(live.s);
  el.classList.toggle('still', live.still);
}

/**
 * Draw `kind` into `el` (which must have a size; the character fills it).
 * Call `destroy` when `el` goes away: it stops the animation loop.
 */
export function mountIQ(
  el: HTMLElement,
  kind: IQKind,
  options: { state?: IQState; still?: boolean } = {}
): IQHandle {
  const draw = KINDS[kind];
  if (!draw) throw new Error(`iQ: unknown kind "${kind}"`);
  ensure();
  const live: Live = {
    s: options.state ?? 'idle',
    still: options.still ?? false,
    stopped: false,
    frame: 0,
    kick: () => {},
    inView: true,
  };
  el.classList.add('qiq');
  el.innerHTML = '';
  draw(el, live);
  cls(el, live);
  return {
    setState: (state) => {
      if (!IQ_STATES.includes(state))
        throw new Error(`iQ: unknown state "${state}"`);
      if (live.s === state) return;
      live.s = state;
      cls(el, live);
      live.kick();
    },
    destroy: () => {
      live.stopped = true;
      cancelAnimationFrame(live.frame);
      live.watch?.disconnect();
      live.sight?.disconnect();
      el.innerHTML = '';
      el.classList.remove('qiq', 'talk', 'listen', 'type', 'still');
      el.style.position = '';
      el.style.overflow = '';
    },
  };
}
