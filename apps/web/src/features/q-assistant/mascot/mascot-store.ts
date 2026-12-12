import { agentHarnessServiceClient } from '@service-agent-harness/client';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import { type Mascot, parseMascot } from './mascot';

/** Where one person's iQ is kept on this device. */
export function mascotKey(userId: string) {
  return `quewd:iq-mascot:${userId}`;
}

function stored(userId: string): unknown {
  try {
    const raw = localStorage.getItem(mascotKey(userId));
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function read(userId: string | undefined): Mascot {
  return parseMascot(userId ? stored(userId) : undefined);
}

function keep(userId: string, mascot: Mascot) {
  try {
    localStorage.setItem(mascotKey(userId), JSON.stringify(mascot));
  } catch {
    // A full or blocked store keeps the pick for this visit only.
  }
}

/** Bumped on every save, so every iQ on screen redraws the new pick. */
const [version, setVersion] = createSignal(0);

/** Where the person's iQ is kept for every device. */
export type MascotServer = {
  /** The saved iQ, `null` when there is none, or `undefined` when the server can't say. */
  read: () => Promise<unknown>;
  /** Save the person's iQ for every device. */
  save: (mascot: Mascot) => Promise<void>;
};

const server: MascotServer = {
  read: async () => {
    const result = await agentHarnessServiceClient.getIqCharacter();
    return result.isOk() ? (result.value.character ?? null) : undefined;
  },
  save: async (mascot) => {
    await agentHarnessServiceClient.setIqCharacter(mascot);
  },
};

const syncs = new Map<string, Promise<void>>();

/** Picks made on this page, per person, so a late server answer can't undo one. */
const picks = new Map<string, number>();

/**
 * Read the person's iQ from the server once per page. A pick made on another
 * device replaces this browser's; a pick only this browser has goes up so the
 * other devices get it. When the server can't be reached, this device's stays.
 */
function syncMascot(userId: string, store: MascotServer): Promise<void> {
  const known = syncs.get(userId);
  if (known) return known;
  const picksBefore = picks.get(userId) ?? 0;
  const sync = store
    .read()
    .catch(() => undefined)
    .then((saved) => {
      if (saved === undefined) return;
      if ((picks.get(userId) ?? 0) !== picksBefore) return;
      if (saved === null) {
        const local = stored(userId);
        if (local !== undefined) {
          void store.save(parseMascot(local)).catch(() => undefined);
        }
        return;
      }
      keep(userId, parseMascot(saved));
      setVersion((n) => n + 1);
    });
  syncs.set(userId, sync);
  return sync;
}

/** Forget the server reads, so the next choice asks again. For tests. */
export function resetMascotSync() {
  syncs.clear();
  picks.clear();
}

/** The signed-in person's iQ: what they picked, on every device. */
export function createMascotChoice(
  userId: Accessor<string | undefined>,
  store: MascotServer = server
) {
  createEffect(() => {
    const id = userId();
    if (id) void syncMascot(id, store);
  });
  const mascot = createMemo(() => {
    version();
    return read(userId());
  });
  const update = (change: Partial<Mascot>) => {
    const id = userId();
    const next = parseMascot({ ...mascot(), ...change });
    if (id) {
      keep(id, next);
      picks.set(id, (picks.get(id) ?? 0) + 1);
      void store.save(next).catch(() => undefined);
    }
    setVersion((n) => n + 1);
  };
  return { mascot, update };
}
