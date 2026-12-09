import { type Accessor, createSignal } from 'solid-js';

/** A split's navigation panel, as the window chrome controls it. */
export type SplitAsideControl = {
  canCollapse: Accessor<boolean>;
  isCollapsed: Accessor<boolean>;
  toggle: () => void;
};

const [asides, setAsides] = createSignal<
  ReadonlyMap<string, SplitAsideControl>
>(new Map());

/** Registers a split's navigation panel; returns its removal. */
export function registerSplitAside(
  splitId: string,
  control: SplitAsideControl
): () => void {
  setAsides((current) => new Map(current).set(splitId, control));
  return () =>
    setAsides((current) => {
      if (current.get(splitId) !== control) return current;
      const next = new Map(current);
      next.delete(splitId);
      return next;
    });
}

/** The navigation panel of a split, if its view has one. */
export function splitAside(
  splitId: string | undefined
): SplitAsideControl | undefined {
  return splitId === undefined ? undefined : asides().get(splitId);
}
