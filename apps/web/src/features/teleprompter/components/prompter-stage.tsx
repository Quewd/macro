import { cn } from '@ui/utils/classname';
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  Index,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import {
  countdownAt,
  glideOffset,
  type Playback,
  positionAt,
} from '../core/playback';
import { isHeading, shownLine } from '../core/script';
import {
  fitStage,
  LINE_HEIGHT,
  readingMask,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type StageLayout,
} from '../core/stage';

const NO_LAYOUT: StageLayout = { tops: [], heights: [], end: 0 };

/**
 * The prompter's picture: the script on black, scrolling under a fixed reading
 * line. It fills its container, scaled from one 1920 × 1080 page.
 *
 * Scrolling writes one transform per animation frame, from the frame's own
 * time. Nothing else runs per frame: no layout, no signals, no messages.
 */
export function PrompterStage(props: {
  lines: string[];
  /** Stage pixels. */
  fontSize: number;
  /** Stage pixels per second. */
  velocity: number;
  playback: Playback;
  mirrorX?: boolean;
  mirrorY?: boolean;
  /** Percent of the height from the top. */
  readingLine: number;
  /** Stage pixels on each side. */
  margin: number;
  highlight: boolean;
  marker: boolean;
  markerHeight: number;
  onMeasure?: (layout: StageLayout) => void;
  class?: string;
}) {
  let frame!: HTMLDivElement;
  let column!: HTMLDivElement;
  const [scale, setScale] = createSignal(0);
  const [layout, setLayout] = createSignal(NO_LAYOUT);
  const [countdown, setCountdown] = createSignal(0);

  const measure = () => {
    const rows = Array.from(column.children) as HTMLElement[];
    const next: StageLayout = {
      tops: rows.map((row) => row.offsetTop),
      heights: rows.map((row) => row.offsetHeight),
      end: Math.max(
        0,
        Math.round(column.offsetHeight - props.fontSize * LINE_HEIGHT)
      ),
    };
    if (JSON.stringify(next) === JSON.stringify(layout())) return;
    // Words moved because the layout changed: follow at once, don't glide.
    snap = true;
    batch(() => {
      setLayout(next);
      props.onMeasure?.(next);
    });
  };

  let request = 0;
  let snap = true;
  /** Where the text is drawn. */
  let shown = 0;
  let jump = { distance: 0, at: 0 };
  let draw: (frameTime: number) => void = () => {};
  const schedule = () => {
    if (!request) request = requestAnimationFrame((time) => draw(time));
  };

  createEffect(
    on(
      [() => props.playback, () => props.velocity, layout],
      ([playback, velocity, { end }]) => {
        // A page's frame clock stops while the Mac sleeps, so tie it to the
        // wall clock the windows share again at every change.
        const clock = Date.now() - performance.now();
        const started = Date.now();
        const from = positionAt(playback, velocity, end, started);
        jump = { distance: snap ? 0 : shown - from, at: started };
        draw = (frameTime) => {
          request = 0;
          snap = false;
          const now = clock + frameTime;
          const target = positionAt(playback, velocity, end, now);
          const glide = glideOffset(jump.distance, now - jump.at);
          shown = target + glide;
          column.style.transform = `translate3d(0, ${-shown}px, 0)`;
          setCountdown(countdownAt(playback, now));
          if ((playback.playing && target < end) || glide !== 0) schedule();
        };
        schedule();
      }
    )
  );

  createEffect(on([() => props.lines, () => props.fontSize], measure));
  onMount(() => {
    const sizes = new ResizeObserver(() => {
      setScale(fitStage(frame.clientWidth, frame.clientHeight));
      measure();
    });
    sizes.observe(frame);
    // The font arriving late wraps the text again.
    sizes.observe(column);
    onCleanup(() => {
      sizes.disconnect();
      cancelAnimationFrame(request);
    });
  });

  const rowTop = () => (STAGE_HEIGHT * props.readingLine) / 100;
  const mask = () =>
    props.highlight
      ? readingMask(rowTop(), props.fontSize * LINE_HEIGHT)
      : 'none';

  const transform = createMemo(() => {
    const x = props.mirrorX ? -scale() : scale();
    const y = props.mirrorY ? -scale() : scale();
    return `translate(-50%, -50%) scale(${x}, ${y})`;
  });

  return (
    <div
      ref={frame}
      class={cn('relative size-full overflow-hidden bg-[black]', props.class)}
      data-testid="prompter-stage"
    >
      <div
        class="absolute top-1/2 left-1/2 overflow-hidden text-[white]"
        style={{
          width: `${STAGE_WIDTH}px`,
          height: `${STAGE_HEIGHT}px`,
          transform: transform(),
        }}
      >
        <div class="absolute inset-0" style={{ 'mask-image': mask() }}>
          <div
            class="absolute"
            style={{
              top: `${rowTop()}px`,
              left: `${props.margin}px`,
              right: `${props.margin}px`,
            }}
          >
            <div
              ref={column}
              class="relative whitespace-pre-wrap break-words font-semibold will-change-transform"
              style={{
                'font-size': `${props.fontSize}px`,
                'line-height': LINE_HEIGHT,
              }}
              data-testid="prompter-text"
            >
              <Index each={props.lines}>
                {(line) => (
                  <p
                    class={isHeading(line()) ? 'opacity-50' : undefined}
                    style={{
                      'min-height': `${props.fontSize * LINE_HEIGHT}px`,
                    }}
                  >
                    {shownLine(line())}
                  </p>
                )}
              </Index>
            </div>
          </div>
        </div>
        <div
          class="absolute left-12 size-0 border-y-[28px] border-y-transparent border-l-[44px] border-l-accent"
          style={{
            top: `${rowTop() + (props.fontSize * LINE_HEIGHT) / 2 - 28}px`,
          }}
          aria-hidden="true"
          data-testid="prompter-arrow"
        />
        <Show when={props.marker}>
          <div
            class="absolute left-1/2 size-24 -translate-x-1/2 -translate-y-1/2 border-4 border-accent/60"
            style={{ top: `${props.markerHeight}%` }}
            aria-hidden="true"
            data-testid="prompter-marker"
          />
        </Show>
        <Show when={countdown() > 0}>
          <div
            class="absolute inset-0 flex items-center justify-center bg-[black]/70 font-bold text-[480px] tabular-nums"
            role="timer"
          >
            {countdown()}
          </div>
        </Show>
      </div>
    </div>
  );
}
