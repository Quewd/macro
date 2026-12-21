/**
 * Copies a generation into the person's "Studio" folder in Assets and links
 * the copy back to its History row. The folder is made once and remembered on
 * the server, so every device saves into the same one.
 */

import { t } from '@app/lib/i18n';
import { forceDssRuleset, uploadFile } from '@core/util/upload';
import { createProject } from '@queries/storage/projects';
import { storageServiceClient } from '@service-storage/client';
import { useQueryClient } from '@tanstack/solid-query';
import { err, ok, type Result } from 'neverthrow';
import { createSignal } from 'solid-js';
import { generationFileName, type StudioGeneration } from '../core/history';
import { studioClient } from '../queries/client';
import { rememberDocument } from '../queries/history';

export type SaveFailure = { kind: 'folder' | 'download' | 'upload' | 'link' };

async function studioFolder(): Promise<Result<string, SaveFailure>> {
  const saved = await studioClient.assetsFolder();
  // Make a folder only when the server says none is saved; an unanswered
  // read would otherwise leave a second "Studio" folder behind.
  if (saved.isErr()) return err({ kind: 'folder' });
  if (saved.value) return ok(saved.value);
  const made = await createProject({
    name: t('studio.assetsFolderName'),
    source: 'studio',
  });
  if (!made) return err({ kind: 'folder' });
  // The server keeps the first folder saved: if another device got there
  // first, save into that one (this device's new folder stays empty).
  const kept = await studioClient.setAssetsFolder(made);
  if (kept.isErr()) return err({ kind: 'folder' });
  return ok(kept.value);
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

/** The folder was deleted in Assets (gone, or in the trash). */
async function folderGone(folderId: string): Promise<boolean> {
  const project = await storageServiceClient.projects.getProject({
    id: folderId,
  });
  if (project.isOk()) return Boolean(project.value.projectMetadata.deletedAt);
  return project.error.some(
    ({ code }) => code === 'NOT_FOUND' || code === 'GONE'
  );
}

async function uploadInto(file: File, folderId: string) {
  const uploaded = await uploadFile(file, forceDssRuleset, {
    projectId: folderId,
    hideProgressIndicator: true,
  });
  if (uploaded.failed || uploaded.destination !== 'dss') return undefined;
  if (uploaded.type !== 'document') return undefined;
  return uploaded.documentId;
}

export async function saveToAssets(
  generation: StudioGeneration
): Promise<Result<StudioGeneration, SaveFailure>> {
  const folder = await studioFolder();
  if (folder.isErr()) return err(folder.error);
  const file = await asFile(generation);
  if (file.isErr()) return err(file.error);
  let documentId = await uploadInto(file.value, folder.value);
  // The saved folder was deleted in Assets: forget it, make a new one, and
  // try once more.
  if (!documentId && (await folderGone(folder.value))) {
    await studioClient.clearAssetsFolder(folder.value);
    const fresh = await studioFolder();
    if (fresh.isErr()) return err(fresh.error);
    documentId = await uploadInto(file.value, fresh.value);
  }
  if (!documentId) return err({ kind: 'upload' });
  const linked = await studioClient.linkDocument(generation.id, documentId);
  if (linked.isErr()) return err({ kind: 'link' });
  return ok(linked.value);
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
