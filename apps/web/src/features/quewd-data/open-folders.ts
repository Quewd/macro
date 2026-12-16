import { makePersistedState } from '@app/lib/persistence';
import { type Accessor, createMemo, createRoot, createSignal } from 'solid-js';
import { z } from 'zod';

const OPEN_KEY = 'quewd:assets-folders:open-ids';
const OPEN_VALUE = z.array(z.string());

/** The folders opened by hand in the Assets sidebar; kept per device. */
const [openedIds, setOpenedIds] = createRoot(() =>
  makePersistedState(createSignal<readonly string[]>([]), {
    storages: {
      restore: () => {
        try {
          const saved = localStorage.getItem(OPEN_KEY);
          return saved ? OPEN_VALUE.parse(JSON.parse(saved)) : undefined;
        } catch {
          // Unreadable state is no state: the folders start closed.
          return undefined;
        }
      },
      write: (value) => localStorage.setItem(OPEN_KEY, JSON.stringify(value)),
    },
  })
);

export type OpenFolders = {
  isOpen: (id: string) => boolean;
  setOpen: (id: string, open: boolean) => void;
  toggle: (id: string) => void;
  /** Every open id, for a tree that takes a list. */
  ids: Accessor<string[]>;
};

/**
 * Which Assets folders are open, as Google Drive keeps them: the ones the
 * person opened, remembered, plus the path to the folder they are in. The path
 * is never saved, so it closes again when they leave it. A folder on the path
 * can still be closed by hand; that lasts until they go somewhere else.
 */
export function createOpenFolders(
  path: Accessor<readonly string[]>
): OpenFolders {
  const opened = createMemo(() => new Set(openedIds()));
  // Keyed by the path itself, so another folder starts with nothing closed.
  const pathKey = createMemo(() => path().join('\n'));
  const onPath = createMemo(() => {
    pathKey();
    return new Set(path());
  });
  const closedHere = createMemo(() => {
    pathKey();
    return createSignal<ReadonlySet<string>>(new Set());
  });
  const isOpen = (id: string) =>
    opened().has(id) || (onPath().has(id) && !closedHere()[0]().has(id));

  const setOpen = (id: string, open: boolean) => {
    if (opened().has(id) !== open)
      setOpenedIds((ids) =>
        open ? [...ids, id] : ids.filter((other) => other !== id)
      );
    if (!onPath().has(id)) return;
    closedHere()[1]((closed) => {
      const next = new Set(closed);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return {
    isOpen,
    setOpen,
    toggle: (id) => setOpen(id, !isOpen(id)),
    ids: createMemo(() =>
      [...new Set([...openedIds(), ...onPath()])].filter(isOpen)
    ),
  };
}
