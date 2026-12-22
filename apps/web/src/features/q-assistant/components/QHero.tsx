import {
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import {
  children,
  createSignal,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { startTumble, stepTumble, tumbleMatrix } from '../core/tumble';

/** Turns the element like a globe, until it unmounts; still under reduced motion. */
function tumble(element: HTMLElement) {
  onMount(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let state = startTumble();
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // A hidden tab resumes where it was, not with one huge turn.
      state = stepTumble(state, Math.min(now - last, 64));
      last = now;
      element.style.transform = tumbleMatrix(state);
      frame = requestAnimationFrame(tick);
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
}

/** How far down iQ reaches from the top of its thread, name included. */
export const Q_HERO_CLEARANCE = 112;

/**
 * On a phone iQ sits on the title bar's row at ChatGPT's measured size (56px
 * wide, its top level with the header buttons' tops, its 37px name overlapping
 * its foot), and messages rest this far below the bar: 12px under the name.
 * With no top safe area (a browser tab) iQ stops 4px under the screen's edge
 * and reaches Q_HERO_CLEARANCE down, as on the desktop.
 */
export const Q_HERO_BELOW_HEADER = 52;

/**
 * Runs the thread behind the title bar, to the very top of its split, for as
 * long as iQ is on screen. The side panel clears the bar by its height.
 */
function useThreadBehindHeader() {
  const panel = useSplitPanel();
  const setBehind = panel?.contentBehindHeader?.[1];
  setBehind?.(true);
  onCleanup(() => setBehind?.(false));
  return panel;
}

interface Span {
  left: number;
  width: number;
}

/** Where the thread sits across its split: the side list may be beside it. */
function createThreadSpan(root: () => HTMLElement | null | undefined) {
  const [span, setSpan] = createSignal<Span>();
  const follow = (thread: HTMLElement) =>
    onMount(() => {
      const split = root();
      if (!split) return;
      const measure = () => {
        const { left, width } = thread.getBoundingClientRect();
        setSpan({ left: left - split.getBoundingClientRect().left, width });
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(thread);
      observer.observe(split);
      onCleanup(() => observer.disconnect());
    });
  return { span, follow };
}

/**
 * The top of iQ's own thread, floating over the conversation like ChatGPT's
 * Atlas: the black wash, and over the title bar the swirl tumbling slowly in
 * 3D with iQ close under it. Its actions live in the title bar. `mark` takes
 * the swirl and word's place (iQ's mascot, named).
 */
export function QHero(props: { mark?: JSX.Element }) {
  const panel = useThreadBehindHeader();
  const { span, follow } = createThreadSpan(() => panel?.panelRef());
  return (
    <>
      <div
        ref={follow}
        // On a phone the page colour runs solid under the header's buttons
        // and fades out under iQ's name, as ChatGPT's does: the buttons and
        // iQ sit above it, the messages scroll away beneath it.
        data-q-wash=""
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 top-0 z-1 h-40 bg-linear-to-b from-scrim/30 via-scrim/10 to-transparent touch:h-[calc(var(--safe-top,0px)+var(--mobile-header-button-size)+1.5rem)] touch:from-surface touch:from-55% touch:via-surface/70 touch:via-75%"
      />
      {/* Over the title bar, which would otherwise take iQ's clicks. */}
      <Show when={panel?.panelRef()} fallback={<Hero mark={props.mark} />}>
        {(root) => (
          <Portal mount={root()}>
            <Hero mark={props.mark} span={span()} />
          </Portal>
        )}
      </Show>
    </>
  );
}

function Hero(props: { mark?: JSX.Element; span?: Span }) {
  // Resolve the mark once: reading props.mark twice would build it twice.
  const mark = children(() => props.mark);
  return (
    <section
      data-q-hero=""
      style={
        props.span && {
          left: `${props.span.left}px`,
          width: `${props.span.width}px`,
        }
      }
      class="pointer-events-none absolute inset-x-0 top-1.5 z-[calc(var(--z-index-split-panel-chrome)+1)] flex flex-col items-center touch:top-[max(0.25rem,calc(var(--safe-top,0px)-14px))]"
    >
      <Show when={mark() === undefined} fallback={mark()}>
        <div
          data-q-swirl=""
          class="relative flex size-20 items-center justify-center perspective-[400px] touch:size-16"
        >
          <div
            ref={(element) => tumble(element)}
            data-q-swirl-spin=""
            class="relative transform-3d will-change-transform"
          >
            <QuewdSwirlIcon class="relative size-14 text-(--quewd-brand-cyan) touch:size-11" />
          </div>
        </div>
        <QuewdWordmark
          word="iQ"
          class="relative mt-1 text-[28px] touch:text-2xl"
        />
      </Show>
    </section>
  );
}
