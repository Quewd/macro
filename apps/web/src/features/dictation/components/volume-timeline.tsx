import { createElementSize } from '@solid-primitives/resize-observer';
import { createEffect, createSignal, on, onCleanup, onMount } from 'solid-js';
import { VOLUME_INTERVAL_MS } from '../core/volume';
import { WAVE_BAR_WIDTH, type WaveBar, waveBars } from '../core/wave';

/** The brand blue ramp (index.css `--quewd-brand-*`), oldest to newest. */
type Ramp = [deep: string, azure: string, cyan: string, light: string];

function readRamp(element: Element): Ramp {
  const style = getComputedStyle(element);
  const token = (name: string) =>
    style.getPropertyValue(`--quewd-brand-${name}`).trim() || 'currentColor';
  return [token('deep'), token('azure'), token('cyan'), token('light')];
}

const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The live voice wave: glossy blue capsules that slide in from the right as
 * the microphone hears you, drawn on a canvas every frame (60 fps) so the
 * strip glides instead of stepping once per level. `live` false holds the
 * last frame (finishing, attaching). Reduced motion draws each level in place
 * with no slide and no glow.
 */
export function VolumeTimeline(props: {
  levels: readonly number[];
  live?: boolean;
}) {
  const [container, setContainer] = createSignal<HTMLDivElement>();
  const size = createElementSize(container);
  let canvas!: HTMLCanvasElement;
  let lastLevelAt = performance.now();
  let frame = 0;
  let ramp: Ramp | undefined;
  const calm = reducedMotion();
  const live = () => props.live !== false;

  const progress = () =>
    calm || !live()
      ? 1
      : Math.min(1, (performance.now() - lastLevelAt) / VOLUME_INTERVAL_MS);

  const draw = () => {
    const context = canvas.getContext?.('2d');
    const width = size.width ?? 0;
    const height = size.height ?? 0;
    if (!context || width <= 0 || height <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    ramp ??= readRamp(canvas);
    paint(context, width, height, {
      ramp,
      bars: waveBars({
        levels: props.levels,
        width,
        height,
        progress: progress(),
      }),
      glow: !calm,
    });
  };

  const loop = () => {
    draw();
    frame = live() && !calm ? requestAnimationFrame(loop) : 0;
  };

  createEffect(
    on(
      () => props.levels,
      () => {
        lastLevelAt = performance.now();
        if (!frame) draw();
      }
    )
  );
  createEffect(
    on([live, () => size.width, () => size.height], () => {
      cancelAnimationFrame(frame);
      frame = 0;
      loop();
    })
  );
  onMount(draw);
  onCleanup(() => cancelAnimationFrame(frame));

  return (
    <div
      ref={setContainer}
      aria-hidden="true"
      data-voice-wave={live() ? 'live' : 'held'}
      class="relative h-9 min-w-0 flex-1 overflow-hidden"
      style={{
        // Bars fade in from the left edge instead of being cut off.
        'mask-image':
          'linear-gradient(to right, transparent 0, black 28px, black 100%)',
        '-webkit-mask-image':
          'linear-gradient(to right, transparent 0, black 28px, black 100%)',
      }}
    >
      <canvas ref={canvas} class="absolute inset-0 size-full" />
    </div>
  );
}

function paint(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: { bars: WaveBar[]; glow: boolean; ramp: Ramp }
) {
  const middle = height / 2;
  // A faint resting line, so silence reads as "listening", not "broken".
  context.fillStyle = 'rgb(47 210 248 / 0.16)';
  context.fillRect(0, middle - 0.5, width, 1);
  if (!options.bars.length) return;

  const [deep, azure, cyan, light] = options.ramp;
  const across = context.createLinearGradient(0, 0, width, 0);
  across.addColorStop(0, deep);
  across.addColorStop(0.55, azure);
  across.addColorStop(0.85, cyan);
  across.addColorStop(1, light);

  context.save();
  if (options.glow) {
    context.shadowColor = 'rgb(25 194 255 / 0.45)';
    context.shadowBlur = 6;
  }
  context.fillStyle = across;
  context.beginPath();
  for (const bar of options.bars) {
    capsule(context, bar.x, middle, bar.height);
  }
  context.fill();
  context.restore();

  // Gloss: a white sheen on the top of every capsule, shade at the bottom.
  context.save();
  context.globalCompositeOperation = 'source-atop';
  const sheen = context.createLinearGradient(0, 0, 0, height);
  sheen.addColorStop(0, 'rgb(255 255 255 / 0.55)');
  sheen.addColorStop(0.42, 'rgb(255 255 255 / 0.08)');
  sheen.addColorStop(0.6, 'rgb(2 30 84 / 0)');
  sheen.addColorStop(1, 'rgb(2 30 84 / 0.35)');
  context.fillStyle = sheen;
  context.fillRect(0, 0, width, height);
  context.restore();
}

function capsule(
  context: CanvasRenderingContext2D,
  x: number,
  middle: number,
  height: number
) {
  const radius = WAVE_BAR_WIDTH / 2;
  const top = middle - height / 2;
  const bottom = middle + height / 2;
  context.moveTo(x - radius, top + radius);
  context.arc(x, top + radius, radius, Math.PI, 0);
  context.lineTo(x + radius, bottom - radius);
  context.arc(x, bottom - radius, radius, 0, Math.PI);
  context.closePath();
}
