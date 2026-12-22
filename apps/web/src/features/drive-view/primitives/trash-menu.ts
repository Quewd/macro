import { type Accessor, createSignal } from 'solid-js';

/** What the Trash page puts in the header's view menu. */
export type TrashMenuAction = {
  label: Accessor<string>;
  /** False while Trash is empty, being searched or busy. */
  enabled: Accessor<boolean>;
  run: () => void;
};

/**
 * Lets the Trash page hand its Empty Trash action to the header's view menu,
 * so the menu opens to something in Trash instead of nothing. The page owns
 * it; the returned function takes it back.
 */
export function createTrashMenuRegistry() {
  const [trashMenu, setTrashMenu] = createSignal<TrashMenuAction>();
  return {
    trashMenu,
    registerTrashMenu: (action: TrashMenuAction) => {
      setTrashMenu(() => action);
      return () =>
        setTrashMenu((current) => (current === action ? undefined : current));
    },
  };
}
