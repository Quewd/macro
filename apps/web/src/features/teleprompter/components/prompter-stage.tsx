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
import type { Look } from '../core/settings';
import {
  fitStage,
  lineHeight,
  readingMask,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type StageLayout,
  textWindow,
} from '../core/stage';
import { PointerMark } from './pointer-mark';

const NO_LAYOUT: StageLayout = { tops: [], heights: [], end: 0 };

/**
 * The prompter's picture: the script, scrolling through a window in the middle
 * of the page. It fills its container, scaled from one 1920 × 1080 page.
 *
 * Scrolling writes one transform per animation frame, from the frame's own
 * time. Nothing else runs per frame: no layout, no signals, no messages.
 */
export function PrompterStage(props: {
  lines: string[];
  look: Look;
  /** Stage pixels per second. */
  velocity: number;
  playback: Playback;
  onMeasure?: (layout: StageLayout) => void;
  class?: string;
}) {
  let frame!: HTMLDivElement;
  let column!: HTMLDivElement;
  const [scale, setScale] = createSignal(0);
  const [layout, setLayout] = createSignal(NO_LAYOUT);
  const [countdown, setCountdown] = createSignal(0);

  const measure = () => {
    // Hidden behind the Camera tab: nothing is laid out to measure.
    if (column.offsetHeight === 0) return;
    const rows = Array.from(column.children) as HTMLElement[];
    const next: StageLayout = {
      tops: rows.map((row) => row.offsetTop),
      heights: rows.map((row) => row.offsetHeight),
      end: Math.max(
        0,
        Math.round(column.offsetHeight - textWindow(props.look).row)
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

  createEffect(
    on(
      [
        () => props.lines,
        () => props.look.font,
        () => props.look.textSize,
        () => props.look.lineSpacing,
        () => props.look.marginX,
      ],
      measure
    )
  );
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

  const view = createMemo(() => textWindow(props.look));
  const mask = () =>
    props.look.highlight ? readingMask(view().reading, view().row) : 'none';

  const transform = createMemo(() => {
    const x = props.look.mirrorX ? -scale() : scale();
    const y = props.look.mirrorY ? -scale() : scale();
    return `translate(-50%, -50%) scale(${x}, ${y})`;
  });

  return (
    <div
      ref={frame}
      class={cn('relative size-full overflow-hidden', props.class)}
      style={{
        'background-color': props.look.background,
        // A filter on the whole picture, so brightness dims the background too.
        filter: `brightness(${props.look.brightness / 100}) contrast(${props.look.contrast / 50})`,
      }}
      data-testid="prompter-stage"
    >
      <div
        class="absolute top-1/2 left-1/2 overflow-hidden"
        style={{
          width: `${STAGE_WIDTH}px`,
          height: `${STAGE_HEIGHT}px`,
          transform: transform(),
        }}
      >
        <div
          class="absolute inset-x-0 overflow-hidden"
          style={{
            top: `${view().top}px`,
            height: `${view().height}px`,
            'mask-image': mask(),
            opacity: props.look.textOpacity / 100,
          }}
          data-testid="prompter-window"
        >
          <div
            class="absolute"
            style={{
              top: `${view().reading}px`,
              left: `${view().side}px`,
              right: `${view().side}px`,
            }}
          >
            <div
              ref={column}
              class="relative whitespace-pre-wrap break-words will-change-transform"
              style={{
                color: props.look.textColor,
                'font-family': `"${props.look.font}", Arial, sans-serif`,
                'font-size': `${props.look.textSize}px`,
                'line-height': lineHeight(props.look),
              }}
              data-testid="prompter-text"
            >
              <Index each={props.lines}>
                {(line) => (
                  <p
                    class={isHeading(line()) ? 'opacity-50' : undefined}
                    style={{ 'min-height': `${view().row}px` }}
                  >
                    {shownLine(line())}
                  </p>
                )}
              </Index>
            </div>
          </div>
        </div>
        <Show when={props.look.overlay}>
          <div
            class="absolute size-[72px] -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${props.look.pointerX}%`,
              top: `${props.look.pointerY}%`,
              color: props.look.pointerColor,
              opacity: props.look.pointerOpacity / 100,
            }}
            data-testid="prompter-marker"
          >
            <PointerMark pointer={props.look.pointer} class="size-full" />
          </div>
        </Show>
        <Show when={countdown() > 0}>
          <div
            class="absolute inset-0 flex items-center justify-center bg-[black]/70 font-bold text-[480px] text-[white] tabular-nums"
            role="timer"
          >
            {countdown()}
          </div>
        </Show>
      </div>
    </div>
  );
}
