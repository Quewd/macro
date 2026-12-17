import { Match, Switch } from 'solid-js';
import type { Pointer } from '../core/settings';

const CORNERS = 'M4 22V4h18M50 4h18v18M68 50v18H50M22 68H4V50';

/** The mark for where to look, drawn in the current color. */
export function PointerMark(props: { pointer: Pointer; class?: string }) {
  return (
    <svg
      viewBox="0 0 72 72"
      class={props.class}
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      aria-hidden="true"
    >
      <Switch>
        <Match when={props.pointer === 'square'}>
          <path d={`${CORNERS}M21 21h30v30H21z`} />
          <circle cx="36" cy="36" r="2" fill="currentColor" stroke="none" />
        </Match>
        <Match when={props.pointer === 'snap'}>
          <path d={`${CORNERS}M36 24v24M24 36h24`} />
        </Match>
        <Match when={props.pointer === 'cross'}>
          <path d="M36 6v60M6 36h60" />
        </Match>
        <Match when={props.pointer === 'circle'}>
          <circle cx="36" cy="36" r="28" />
          <circle cx="36" cy="36" r="4" fill="currentColor" stroke="none" />
        </Match>
        <Match when={props.pointer === 'dot'}>
          <circle cx="36" cy="36" r="14" fill="currentColor" stroke="none" />
        </Match>
      </Switch>
    </svg>
  );
}
