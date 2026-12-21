/**
 * Copies a generation into the person's "Studio" folder in Assets and links
 * the copy back to its History row. The folder is made once and remembered on
 * the server, so every device saves into the same one.
 */

import { t } from '@app/lib/i18n';
import { forceDssRuleset, uploadFile } from '@core/util/upload';
import { createProject } from '@queries/storage/projects';
import { useQueryClient } from '@tanstack/solid-query';
import { err, ok, type Result } from 'neverthrow';
import { createSignal } from 'solid-js';
import { generationFileName, type StudioGeneration } from '../core/history';
import { studioClient } from '../queries/client';
import { rememberDocument } from '../queries/history';

export type SaveFailure = { kind: 'folder' | 'download' | 'upload' | 'link' };

async function studioFolder(): Promise<Result<string, SaveFailure>> {
  const saved = await studioClient.assetsFolder();
  if (saved.isOk() && saved.value) return ok(saved.value);
  const made = await createProject({
    name: t('studio.assetsFolderName'),
    source: 'studio',
  });
  if (!made) return err({ kind: 'folder' });
  // Losing the race to another device only leaves an empty folder behind.
  await studioClient.setAssetsFolder(made);
  return ok(made);
}

async function asFile(
  generation: StudioGeneration
): Promise<Result<File, SaveFailure>> {
  // A static file URL, not a service API: plain fetch is the only way to read it.
  const response = await fetch(generation.url).catch(() => undefined);
  if (!response?.ok) return err({ kind: 'download' });
  const blob = await response.blob();
  return ok(
    new File([blob], generationFileName(generation), { type: blob.type })
  );
}

export async function saveToAssets(
  generation: StudioGeneration
): Promise<Result<StudioGeneration, SaveFailure>> {
  const folder = await studioFolder();
  if (folder.isErr()) return err(folder.error);
  const file = await asFile(generation);
  if (file.isErr()) return err(file.error);
  const uploaded = await uploadFile(file.value, forceDssRuleset, {
    projectId: folder.value,
    hideProgressIndicator: true,
  });
  if (uploaded.failed || uploaded.destination !== 'dss') {
    return err({ kind: 'upload' });
  }
  if (uploaded.type !== 'document') return err({ kind: 'upload' });
  const linked = await studioClient.linkDocument(
    generation.id,
    uploaded.documentId
  );
  if (linked.isErr()) return err({ kind: 'link' });
  return ok(linked.value);
}

const without = (ids: readonly string[], id: string) =>
  ids.filter((item) => item !== id);

/**
 * Save state per generation id, with the action that saves one. Several
 * generations can save at once; a second save of the same one waits its turn.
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
