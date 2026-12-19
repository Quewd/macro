import type { JSX } from 'solid-js';

const DRAG_TYPE = 'application/x-quewd-conversation';

/** Make an element drag one conversation, by its identity. */
export function conversationDragSource(identity: () => string) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer?.setData(DRAG_TYPE, identity());
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    },
  } satisfies JSX.HTMLAttributes<HTMLElement>;
}

/** Make an element take a dragged conversation; `over` says whether one is above it. */
export function conversationDropTarget(
  onDrop: (identity: string) => void,
  setOver: (over: boolean) => void
) {
  const carries = (event: DragEvent) =>
    event.dataTransfer?.types.includes(DRAG_TYPE) ?? false;
  return {
    onDragOver: (event: DragEvent) => {
      if (!carries(event)) return;
      event.preventDefault();
      setOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (event.currentTarget === event.target) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      setOver(false);
      const identity = event.dataTransfer?.getData(DRAG_TYPE);
      if (!identity) return;
      event.preventDefault();
      onDrop(identity);
    },
  } satisfies JSX.HTMLAttributes<HTMLElement>;
}
