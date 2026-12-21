import type { JSX } from 'solid-js';

/**
 * Content that sits inside a `role="grid"` list but is not one of its rows: a
 * pinned tutorial, a loading, empty or error state, a warning. A grid may own
 * only rows, so this wraps the content in a row with one cell. Both wrappers
 * are `display: contents` and leave the layout as it was.
 */
export function GridContentRow(props: { children: JSX.Element }) {
  return (
    <div role="row" class="contents">
      <div role="gridcell" class="contents">
        {props.children}
      </div>
    </div>
  );
}
