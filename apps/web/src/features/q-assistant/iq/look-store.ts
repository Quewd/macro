import { fireAndForget } from '@core/util/fireAndForget';
import { agentHarnessServiceClient } from '@service-agent-harness/client';
import {
  type Accessor,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
} from 'solid-js';
import { type IQCharacter, type IQLook, parseIQLook, readIQLook } from './look';

/** Where one person's iQ is kept on this device. */
export function iqLookKey(userId: string) {
  return `quewd:iq-look:${userId}`;
}

function stored(userId: string): unknown {
  try {
    const raw = localStorage.getItem(iqLookKey(userId));
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function read(userId: string | undefined): IQLook {
  return parseIQLook(userId ? stored(userId) : undefined);
}

function keep(userId: string, look: IQLook) {
  try {
    localStorage.setItem(iqLookKey(userId), JSON.stringify(look));
  } catch {
    // A full or blocked store keeps the pick for this visit only.
  }
}

/** Bumped on every save, so every iQ on screen redraws the new pick. */
const [version, setVersion] = createSignal(0);

/** Where the person's iQ is kept for every device. */
export type IQLookServer = {
  /** The saved iQ, `null` when there is none, or `undefined` when the server can't say. */
  read: () => Promise<unknown>;
  /** Save the person's iQ for every device. */
  save: (look: IQLook) => Promise<void>;
};

const server: IQLookServer = {
  read: async () => {
    const result = await agentHarnessServiceClient.getIqCharacter();
    return result.isOk() ? (result.value.character ?? null) : undefined;
  },
  save: async (look) => {
    await agentHarnessServiceClient.setIqCharacter(look);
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
function syncIQLook(userId: string, store: IQLookServer): Promise<void> {
  const known = syncs.get(userId);
  if (known) return known;
  const picksBefore = picks.get(userId) ?? 0;
  const sync = store
    .read()
    .catch(() => undefined)
    .then((saved) => {
      if (saved === undefined) return;
      if ((picks.get(userId) ?? 0) !== picksBefore) return;
      const look = readIQLook(saved);
      if (!look) {
        // Nothing (or only an old mascot) on the server: this device's pick stays and goes up.
        const local = readIQLook(stored(userId));
        if (local) void store.save(local).catch(() => undefined);
        return;
      }
      keep(userId, look);
      setVersion((n) => n + 1);
    });
  syncs.set(userId, sync);
  return sync;
}

/** Forget the server reads, so the next choice asks again. For tests. */
export function resetIQLookSync() {
  syncs.clear();
  picks.clear();
  characters.clear();
}

/** The signed-in person's iQ: what they picked, on every device. */
export function createIQLookChoice(
  userId: Accessor<string | undefined>,
  store: IQLookServer = server
) {
  createEffect(() => {
    const id = userId();
    if (id) fireAndForget(syncIQLook(id, store), 'iq.look.sync');
  });
  const look = createMemo(() => {
    version();
    return read(userId());
  });
  const update = (picked: IQLook) => {
    const id = userId();
    const next = parseIQLook(picked);
    if (id) {
      keep(id, next);
      picks.set(id, (picks.get(id) ?? 0) + 1);
      void store.save(next).catch(() => undefined);
    }
    setVersion((n) => n + 1);
  };
  return { look, update };
}

/** One reader per person, shared by every iQ icon on the page. */
const characters = new Map<string, Accessor<IQCharacter>>();

/**
 * The character a person picked, read once per page and shared: the icons in
 * the sidebar, menus and lists all draw from the same reader instead of each
 * keeping its own copy of the pick. Nobody signed in reads the default.
 */
export function iqCharacterOf(userId: string | undefined): IQCharacter {
  if (!userId) return read(undefined).character;
  let character = characters.get(userId);
  if (!character) {
    character = createRoot(() => {
      fireAndForget(syncIQLook(userId, server), 'iq.look.sync');
      return createMemo(() => {
        version();
        return read(userId).character;
      });
    });
    characters.set(userId, character);
  }
  return character();
}
