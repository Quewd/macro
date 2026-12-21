import { cn } from '@ui';
import { createEffect, createSignal, on, onCleanup } from 'solid-js';
import { type IQKind, type IQState, mountIQ } from './quewd-iq';

/** Whether the person asks for reduced motion, following changes. */
function createReducedMotion() {
  const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const [reduced, setReduced] = createSignal(query?.matches ?? false);
  if (query) {
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    onCleanup(() => query.removeEventListener('change', change));
  }
  return reduced;
}

/**
 * One of iQ's eight drawings, filling its box (give it a size with `class`).
 * It follows `state`, holds still for people who ask for reduced motion, and
 * stops drawing when it leaves the page.
 */
export function IQCharacter(props: {
  kind: IQKind;
  state?: IQState;
  /** Hold one frame even when motion is allowed (picker tiles). */
  still?: boolean;
  class?: string;
}) {
  const reduced = createReducedMotion();
  let host: HTMLSpanElement | undefined;
  createEffect(
    on(
      () => [props.kind, props.still || reduced()] as const,
      ([kind, still]) => {
        if (!host) return;
        const handle = mountIQ(host, kind, {
          state: props.state ?? 'idle',
          still,
        });
        createEffect(
          on(
            () => props.state ?? 'idle',
            (state) => handle.setState(state),
            { defer: true }
          )
        );
        onCleanup(() => handle.destroy());
      }
    )
  );
  return (
    <span
      ref={host}
      data-iq-character={props.kind}
      aria-hidden="true"
      class={cn('block', props.class)}
    />
  );
}
