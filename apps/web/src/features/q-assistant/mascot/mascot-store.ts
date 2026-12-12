import { type Accessor, createMemo, createSignal } from 'solid-js';
import { type Mascot, parseMascot } from './mascot';

/** Where one person's iQ is kept on this device. */
export function mascotKey(userId: string) {
  return `quewd:iq-mascot:${userId}`;
}

function read(userId: string | undefined): Mascot {
  if (!userId) return parseMascot(undefined);
  try {
    const raw = localStorage.getItem(mascotKey(userId));
    return parseMascot(raw ? JSON.parse(raw) : undefined);
  } catch {
    return parseMascot(undefined);
  }
}

/** Bumped on every save, so every iQ on screen redraws the new pick. */
const [version, setVersion] = createSignal(0);

/** The signed-in person's iQ: what they picked, saved under their id. */
export function createMascotChoice(userId: Accessor<string | undefined>) {
  const mascot = createMemo(() => {
    version();
    return read(userId());
  });
  const update = (change: Partial<Mascot>) => {
    const id = userId();
    const next = parseMascot({ ...mascot(), ...change });
    if (id) {
      try {
        localStorage.setItem(mascotKey(id), JSON.stringify(next));
      } catch {
        // A full or blocked store keeps the pick for this visit only.
      }
    }
    setVersion((n) => n + 1);
  };
  return { mascot, update };
}
