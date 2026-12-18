import { createSignal } from 'solid-js';

/** What the person held while clicking. */
export type SelectKeys = { shift?: boolean; meta?: boolean };

export type SelectionState = {
  selected: ReadonlySet<string>;
  /** Where a Shift range starts: the last row clicked without Shift. */
  anchor?: string;
};

/**
 * The selection after a click on `id`. `order` is every row as drawn (folders,
 * then files). A plain click selects that row alone; Cmd or Ctrl adds or
 * removes it; Shift selects from the anchor to it.
 */
export function nextSelection(
  state: SelectionState,
  id: string,
  order: readonly string[],
  keys: SelectKeys
): SelectionState {
  if (keys.meta && !keys.shift) {
    const selected = new Set(state.selected);
    if (!selected.delete(id)) selected.add(id);
    return { selected, anchor: id };
  }
  const from = state.anchor ? order.indexOf(state.anchor) : -1;
  const to = order.indexOf(id);
  if (keys.shift && from >= 0 && to >= 0) {
    const [start, end] = from < to ? [from, to] : [to, from];
    const range = order.slice(start, end + 1);
    const selected = keys.meta
      ? new Set([...state.selected, ...range])
      : new Set(range);
    return { selected, anchor: state.anchor };
  }
  return { selected: new Set([id]), anchor: id };
}

const [state, setState] = createSignal<SelectionState>({
  selected: new Set(),
});
const [order, setOrder] = createSignal<readonly string[]>([]);

export const importedSelected = () => state().selected;
export const isImportedSelected = (id: string) => state().selected.has(id);

/** The rows as drawn now, so a Shift range follows what the person sees. */
export const setImportedOrder = (ids: readonly string[]) => {
  setOrder(ids);
  // Rows that left the page (another folder, a filter) leave the selection.
  const present = new Set(ids);
  const kept = [...state().selected].filter((id) => present.has(id));
  if (kept.length !== state().selected.size)
    setState({ selected: new Set(kept), anchor: state().anchor });
};

export const selectImported = (id: string, keys: SelectKeys = {}) =>
  setState(nextSelection(state(), id, order(), keys));

export const selectAllImported = () =>
  setState({ selected: new Set(order()), anchor: order()[0] });

export const clearImportedSelection = () => setState({ selected: new Set() });
