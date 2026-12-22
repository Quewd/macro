import {
  deserializeFacetSelection,
  normalizeFacetSelection,
} from '@app/features/soup/filters/facets/selection';
import type { FacetSelection } from '@app/features/soup/filters/facets/types';
import {
  type CreateSearchParamsOptions,
  createSearchParamsCodec,
  isSafeName,
  type SerializedSearchParams,
  takeLast,
} from '@app/lib/split-router';
import { z } from 'zod';

const searchSchema = z.object({
  scope: z.enum(['default', 'all', 'attachments']),
  sort: z.enum(['updated_at', 'created_at', 'viewed_at', 'name']),
  facets: z.record(z.string(), z.array(z.string())),
  commentId: z.string(),
  /** The imported quewd.com folder on screen, so it has its own address. */
  imported: z.string(),
  /**
   * What the Assets root shows: the category landing, the Projects list or
   * the Clients list. In the address so Back returns to the landing.
   */
  root: z.enum(['categories', 'projects', 'clients']),
  /** The Assets page shown in place of the folder view (Recordings, Media…). */
  view: z.string(),
});
export type DriveSearchParams = z.infer<typeof searchSchema>;
const reservedSearchFields = new Set([
  'scope',
  'sort',
  'facets',
  'commentId',
  'imported',
  'root',
  'view',
]);

/**
 * The `root` address value. `files` is what the Projects list was called before
 * Clients had its own; old links still open Projects.
 */
export function parseRootView(
  value: string | undefined
): DriveSearchParams['root'] | undefined {
  if (value === 'files') return 'projects';
  if (value === 'categories' || value === 'projects' || value === 'clients')
    return value;
  return undefined;
}

export const driveSearch = {
  namespace: 'drive',
  schema: searchSchema,
  defaults: {
    scope: 'default',
    sort: 'updated_at',
    facets: {},
    commentId: '',
    imported: '',
    root: 'categories',
    view: '',
  } as DriveSearchParams,
  serialize(value, { defaults }): SerializedSearchParams | undefined {
    const params: SerializedSearchParams = {};
    if (value.scope !== defaults.scope) params.scope = [value.scope];
    if (value.sort !== defaults.sort) params.sort = [value.sort];
    if (value.commentId !== defaults.commentId)
      params.commentId = [value.commentId];
    if (value.imported !== defaults.imported)
      params.imported = [value.imported];
    if (value.root !== defaults.root) params.root = [value.root];
    if (value.view !== defaults.view) params.view = [value.view];
    for (const [field, values] of Object.entries(
      normalizeFacetSelection(value.facets)
    )) {
      if (isSafeName(field) && !reservedSearchFields.has(field))
        params[field] = values;
    }
    return Object.keys(params).length ? params : undefined;
  },
  deserialize(params) {
    const scope = takeLast(params.scope);
    const sort = takeLast(params.sort);
    const commentId = takeLast(params.commentId);
    const imported = takeLast(params.imported);
    const root = parseRootView(takeLast(params.root));
    const view = takeLast(params.view);
    const legacy = takeLast(params.facets);
    const facets: Record<string, string[]> =
      legacy === undefined ? {} : deserializeFacetSelection(legacy);
    delete facets.commentId;
    for (const [field, values] of Object.entries(params)) {
      if (!reservedSearchFields.has(field)) facets[field] = values;
    }
    return {
      ...(scope === undefined
        ? {}
        : { scope: scope as DriveSearchParams['scope'] }),
      ...(sort === undefined
        ? {}
        : { sort: sort as DriveSearchParams['sort'] }),
      ...(commentId === undefined ? {} : { commentId }),
      ...(imported === undefined ? {} : { imported }),
      ...(root === undefined ? {} : { root }),
      ...(view === undefined ? {} : { view }),
      facets: normalizeFacetSelection(facets),
    };
  },
} satisfies CreateSearchParamsOptions<DriveSearchParams>;

export const driveSearchCodec = createSearchParamsCodec(driveSearch);

/** Route search that opens Drive filtered to `facets`, for links that name a filter. */
export const driveFacetsSearchUpdate = (facets: FacetSelection) => ({
  [driveSearch.namespace]: driveSearchCodec.serialize({
    ...driveSearch.defaults,
    facets,
  }),
});
