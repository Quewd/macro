import {
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';
import { type JSX, onCleanup, onMount, Show } from 'solid-js';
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

/**
 * The top of iQ's own thread: the black wash the title bar fades into, the
 * swirl tumbling slowly in 3D, and iQ close under it. Its actions live in the
 * title bar. `mark` takes the swirl and word's place (iQ's mascot, named).
 */
export function QHero(props: { mark?: JSX.Element }) {
  return (
    <section
      data-q-hero=""
      class="relative flex w-full shrink-0 flex-col items-center pt-4 pb-2 touch:pt-[calc(var(--mobile-content-inset-top,0px)+1.25rem)]"
    >
      <div
        data-q-wash=""
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 top-0 h-40 bg-linear-to-b from-black/60 to-transparent"
      />
      <Show when={props.mark === undefined} fallback={props.mark}>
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
