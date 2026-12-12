import { createSignal } from 'solid-js';

/**
 * Messages written to an agent (iQ above all) while the cloud can't be
 * reached: kept on this device, shown as waiting, and sent in order once it
 * is back, so a conversation carries on through an outage.
 */
export type HeldMessage = { id: string; prompt: string; heldAt: number };

/** What happened to one message when it was sent. */
export type Delivery = 'sent' | 'unreachable' | 'refused';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY_PREFIX = 'quewd.agentOutbox.';

function read(store: Store, key: string): HeldMessage[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(key) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter(
          (m): m is HeldMessage =>
            typeof m?.id === 'string' && typeof m?.prompt === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

/** Whether a failed send failed because the service couldn't be reached. */
export function wentOffline(errors: readonly { code: string }[]): boolean {
  return errors.some((error) => error.code === 'NETWORK_ERROR');
}

export function createOfflineOutbox(store: Store, sessionId: string) {
  const key = `${KEY_PREFIX}${sessionId}`;
  const [held, setHeld] = createSignal<HeldMessage[]>(read(store, key));
  let flushing = false;

  const save = (next: HeldMessage[]) => {
    setHeld(next);
    try {
      if (next.length === 0) store.removeItem(key);
      else store.setItem(key, JSON.stringify(next));
    } catch {
      // A full or blocked store keeps the messages for this visit only.
    }
  };

  return {
    held,
    hold(prompt: string): HeldMessage {
      const message = { id: crypto.randomUUID(), prompt, heldAt: Date.now() };
      save([...held(), message]);
      return message;
    },
    remove(id: string) {
      save(held().filter((m) => m.id !== id));
    },
    /** Sends what is held, oldest first, stopping while still unreachable. */
    async flush(deliver: (prompt: string) => Promise<Delivery>) {
      if (flushing) return;
      flushing = true;
      try {
        for (const message of held()) {
          const outcome = await deliver(message.prompt);
          if (outcome === 'unreachable') return;
          save(held().filter((m) => m.id !== message.id));
        }
      } finally {
        flushing = false;
      }
    },
  };
}
