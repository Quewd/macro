import type { JSX } from 'solid-js';

/**
 * A phone header's right-hand actions, together in one pill as tall as the
 * Back button beside them (Eric 2026-12-22), never separate circles. Put plain
 * icon buttons inside; index.css sizes them.
 */
export function MobileHeaderActions(props: { children: JSX.Element }) {
  return (
    <div
      data-header-actions=""
      class="island flex shrink-0 items-center rounded-full"
    >
      {props.children}
    </div>
  );
}
