/**
 * An image iQ or chat makes is filed by the server into the person's Studio
 * History and their "Studio" folder in Assets. A chat card only refreshes
 * Studio's History, and retries what the server reports failed: the History
 * row (without a new charge) or the Assets copy.
 */

import { useQueryClient } from '@tanstack/solid-query';
import { createSignal } from 'solid-js';
import type { PendingRecord } from '../core/history';
import { studioClient } from '../queries/client';
import { refreshStudioHistory, rememberDocument } from '../queries/history';

/** Where a chat image's Assets copy stands on this device. */
export type ChatImageSave = 'saving' | 'saved' | 'failed';

/** For a chat tool card: refresh Studio's History, retry a failed copy. */
export function createChatImageAssets() {
  const client = useQueryClient();
  const [states, setStates] = createSignal<Record<string, ChatImageSave>>({});
  const set = (id: string, state: ChatImageSave) =>
    setStates((all) => ({ ...all, [id]: state }));
  const refresh = () => refreshStudioHistory(client);
  return {
    state: (id: string): ChatImageSave | undefined => states()[id],
    refresh,
    async retry(generationId: string) {
      if (states()[generationId] === 'saving') return;
      set(generationId, 'saving');
      // The server answers the row as linked; a repeat is safe.
      const saved = await studioClient.saveToAssets(generationId);
      if (saved.isErr()) {
        set(generationId, 'failed');
        return;
      }
      set(generationId, 'saved');
      rememberDocument(client, saved.value);
      await refresh();
    },
    /** Write a History row the server could not; links its Assets copy. */
    async record(pending: PendingRecord) {
      const id = pending.generationId;
      if (states()[id] === 'saving') return;
      set(id, 'saving');
      const recorded = await studioClient.record(pending);
      if (recorded.isErr()) {
        set(id, 'failed');
        return;
      }
      set(id, 'saved');
      await refresh();
    },
  };
}
