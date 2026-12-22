/**
 * Saves a generation into the person's "Studio" folder in Assets. The server
 * files every image there as it is made; this is the retry for one whose
 * copy did not go through. The server makes the folder, files the image and
 * links it, keeping one copy even when two devices save at once.
 */

import { useQueryClient } from '@tanstack/solid-query';
import { err, ok, type Result } from 'neverthrow';
import { createSignal } from 'solid-js';
import type { StudioGeneration } from '../core/history';
import { studioClient } from '../queries/client';
import { rememberDocument } from '../queries/history';

export type SaveFailure = { kind: 'save' };

export async function saveToAssets(
  generation: StudioGeneration
): Promise<Result<StudioGeneration, SaveFailure>> {
  if (generation.documentId) return ok(generation);
  const saved = await studioClient.saveToAssets(generation.id);
  if (saved.isErr()) return err({ kind: 'save' });
  return ok(saved.value);
}

const without = (ids: readonly string[], id: string) =>
  ids.filter((item) => item !== id);

/**
 * Save state per generation id, with the action that saves one. Several
 * generations can save at once; saving one that is already saving, or already
 * in Assets, does nothing.
 */
export function createSaveToAssets() {
  const client = useQueryClient();
  const [saving, setSaving] = createSignal<readonly string[]>([]);
  const [failed, setFailed] = createSignal<readonly string[]>([]);
  return {
    saving: (id: string) => saving().includes(id),
    failed: (id: string) => failed().includes(id),
    async save(generation: StudioGeneration) {
      const id = generation.id;
      if (generation.documentId || saving().includes(id)) return;
      setFailed((ids) => without(ids, id));
      setSaving((ids) => [...ids, id]);
      const result = await saveToAssets(generation);
      setSaving((ids) => without(ids, id));
      if (result.isErr()) {
        setFailed((ids) => [...ids, id]);
        return;
      }
      rememberDocument(client, result.value);
    },
  };
}
