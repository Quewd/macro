import {
  EMPTY_TAG_FACET_CONTEXT,
  testFacets,
} from '@app/features/soup/filters';
import { startOfDay } from 'date-fns';
import {
  DRIVE_FACETS,
  type DriveFacetEntity,
} from '../drive-view/filters/drive-facets';
import type { QuewdSearchHit, QuewdSearchType } from './drive-api';
import { quewdFileAsEntity } from './imported-media';
import { toFile } from './model';

/** The controls menu's filters that reach the library: Type and Modified. */
export type LibraryFacets = {
  type?: readonly string[];
  modified?: readonly string[];
};

/** The library kind each Type choice belongs to, for the server's narrowing. */
const LIBRARY_KIND: Record<string, QuewdSearchType> = {
  'file-video': 'video',
  'file-image': 'image',
  'file-audio': 'audio',
  'file-pdf': 'document',
  'file-docx': 'document',
  'file-text': 'document',
  'doc-markdown': 'document',
};

/**
 * The one library kind the Type choices all fall in, which the search can
 * narrow to; none when they span kinds (the results are then filtered here).
 */
export function libraryTypeFor(
  typeIds: readonly string[] | undefined
): QuewdSearchType | undefined {
  const kinds = new Set((typeIds ?? []).map((id) => LIBRARY_KIND[id]));
  if (kinds.size !== 1) return undefined;
  const [kind] = kinds;
  return kind;
}

/** A search hit in the shape the Drive filters test. */
function hitAsEntity(hit: QuewdSearchHit): DriveFacetEntity {
  const created =
    typeof hit.metadata.createdAt === 'string'
      ? hit.metadata.createdAt
      : undefined;
  const updated =
    typeof hit.metadata.updatedAt === 'string'
      ? hit.metadata.updatedAt
      : undefined;
  const name =
    typeof hit.metadata.name === 'string' ? hit.metadata.name : hit.quewdId;
  if (hit.kind === 'folder')
    return {
      type: 'project',
      id: `quewd:${hit.quewdId}`,
      name,
      ownerId: '',
      createdAt: created,
      updatedAt: updated,
    };
  return {
    ...quewdFileAsEntity(toFile({ ...hit, kind: 'file' })),
    createdAt: created,
    updatedAt: updated,
  };
}

/**
 * Whether a library hit passes the controls menu's Type and Modified
 * filters, by the same rules the app's own items are filtered with. A Type
 * choice leaves folders out, as it does in the list.
 */
export function passesLibraryFacets(
  hit: QuewdSearchHit,
  facets: LibraryFacets,
  now: Date = new Date()
): boolean {
  return testFacets(
    { type: [...(facets.type ?? [])], modified: [...(facets.modified ?? [])] },
    DRIVE_FACETS,
    hitAsEntity(hit),
    { ...EMPTY_TAG_FACET_CONTEXT, now: startOfDay(now) }
  );
}
