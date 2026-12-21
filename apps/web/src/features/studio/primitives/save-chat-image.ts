/**
 * An image iQ or chat makes is already a row in the person's Studio History
 * (the server records it). This copies it into their "Studio" folder in
 * Assets with Studio's own {@link saveToAssets}, and refreshes Studio's
 * History so an open Studio page shows it.
 */

import { useQueryClient } from '@tanstack/solid-query';
import { err, ok, type Result } from 'neverthrow';
import type { HistoryPage, StudioGeneration } from '../core/history';
import { studioClient } from '../queries/client';
import { studioKeys } from '../queries/keys';
import { type SaveFailure, saveToAssets } from './save-to-assets';

/** The Studio tool the chat's image tool records under. */
const CHAT_IMAGE_TOOL = 'image';

/** Rows already handed to Assets in this app session, by History id. */
const started = new Set<string>();

export type ChatImageFailure = SaveFailure | { kind: 'missing' };

/** What saving needs: the newest History page, and Studio's Assets save. */
export type ChatImageDeps = {
  newestHistory: () => Promise<Result<HistoryPage, unknown>>;
  save: (
    generation: StudioGeneration
  ) => Promise<Result<StudioGeneration, SaveFailure>>;
};

const STUDIO_DEPS: ChatImageDeps = {
  newestHistory: () => studioClient.history(CHAT_IMAGE_TOOL, undefined),
  save: saveToAssets,
};

/**
 * Copy History row `generationId` into Assets once. A row that is already in
 * Assets, or already being saved from this device, is left alone.
 */
export async function saveChatImage(
  generationId: string,
  deps: ChatImageDeps = STUDIO_DEPS
): Promise<Result<StudioGeneration | undefined, ChatImageFailure>> {
  if (started.has(generationId)) return ok(undefined);
  started.add(generationId);
  // The row was just made, so it is on the first (newest) page.
  const page = await deps.newestHistory();
  if (page.isErr()) {
    started.delete(generationId);
    return err({ kind: 'missing' });
  }
  const row = page.value.generations.find(({ id }) => id === generationId);
  if (!row) {
    started.delete(generationId);
    return err({ kind: 'missing' });
  }
  if (row.documentId) return ok(row);
  const saved = await deps.save(row);
  if (saved.isErr()) started.delete(generationId);
  return saved;
}

/** For a chat tool card: save one image and refresh Studio's History. */
export function createSaveChatImage() {
  const client = useQueryClient();
  const refreshHistory = () =>
    client.invalidateQueries({
      queryKey: studioKeys.history(CHAT_IMAGE_TOOL).queryKey,
    });
  return async (generationId: string) => {
    // The row is already in History: show it now, not after the upload.
    await refreshHistory();
    const result = await saveChatImage(generationId);
    await refreshHistory();
    return result;
  };
}

/** Tests only: forget which rows this session started saving. */
export function resetSavedChatImages() {
  started.clear();
}
