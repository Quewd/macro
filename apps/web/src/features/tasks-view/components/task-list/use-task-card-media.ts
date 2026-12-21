import { driveItemKind } from '@app/features/drive-view/core/drive-items';
import {
  thumbnailKey,
  thumbnailUrls,
} from '@app/features/drive-view/thumbnails/thumbnail-url-cache';
import { isAccessiblePreviewItem, useItemPreview } from '@queries/preview';
import type { EntityReference } from '@service-properties/generated/schemas/entityReference';
import { type Accessor, createMemo, createResource, mapArray } from 'solid-js';

/** Linked files looked at per card; the picture is the first one that fits. */
const MAX_LINKED_FILES = 8;

export type TaskCardMediaKind = 'image' | 'video';

export type TaskCardMediaCandidate = {
  id: string;
  loading: boolean;
  accessible: boolean;
  fileType?: string;
};

/**
 * The task's first linked image or video file, in link order. Waits while an
 * earlier link is still loading, so a later file never shows first.
 */
export function firstTaskCardMedia(
  candidates: readonly TaskCardMediaCandidate[]
): { id: string; kind: TaskCardMediaKind } | undefined {
  for (const c of candidates) {
    if (c.loading) return undefined;
    if (!c.accessible) continue;
    const kind = driveItemKind({ type: 'document', fileType: c.fileType });
    if (kind === 'image' || kind === 'video') return { id: c.id, kind };
  }
  return undefined;
}

/** The reads the card's picture needs; tests pass their own. */
export type TaskCardMediaDeps = {
  /** Preview of one linked file: loading, access and file type. */
  preview: (id: string) => Accessor<TaskCardMediaCandidate>;
  /** Signed URL for a file the viewer can open, or undefined. */
  signedUrl: (id: string) => Promise<string | undefined>;
};

function previewCandidate(id: string): Accessor<TaskCardMediaCandidate> {
  const [preview] = useItemPreview(() => ({ id, type: 'document' }));
  return () => {
    const item = preview();
    if (!item || item.loading) return { id, loading: true, accessible: false };
    const accessible = isAccessiblePreviewItem(item);
    return {
      id,
      loading: false,
      accessible,
      fileType:
        accessible && 'fileType' in item
          ? (item.fileType ?? undefined)
          : undefined,
    };
  };
}

const ASSET_READS: TaskCardMediaDeps = {
  preview: previewCandidate,
  signedUrl: (id) => thumbnailUrls.get(thumbnailKey({ kind: 'document', id })),
};

/**
 * Picture for a task card: the first image or video among the task's linked
 * files (Relevant Docs), read with the same preview and signed-URL lookups the
 * Assets tiles use. Nothing linked, no access or no media: undefined.
 */
export function useTaskCardMedia(
  refs: Accessor<readonly EntityReference[]>,
  deps: TaskCardMediaDeps = ASSET_READS
) {
  const ids = createMemo(
    () =>
      refs()
        .filter((r) => r.entity_type === 'DOCUMENT')
        .slice(0, MAX_LINKED_FILES)
        .map((r) => r.entity_id),
    undefined,
    { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) }
  );

  const previews = mapArray(ids, (id) => deps.preview(id));

  const pick = createMemo(() => firstTaskCardMedia(previews().map((p) => p())));
  const pickedId = () => pick()?.id;

  const [signed] = createResource(pickedId, (id) => deps.signedUrl(id));

  return {
    kind: () => pick()?.kind,
    url: () => (pick() && !signed.error ? signed.latest : undefined),
  };
}
