import type { DriveMediaAlbum } from './drive-media-albums';
import type { DriveState } from './types';

const ALBUM_FACETS: Record<string, DriveMediaAlbum> = {
  'file-image': 'images',
  'file-video': 'videos',
  'file-audio': 'audio',
  'file-text': 'text',
};

/** The type facet that lists an album, for opening its full view. */
export const ALBUM_FACET: Record<DriveMediaAlbum, string> = {
  images: 'file-image',
  videos: 'file-video',
  audio: 'file-audio',
  text: 'file-text',
};

/**
 * The album a My files view is filtered to, only when that single Type is the
 * whole filter: no search text, no other facet, not inside a folder. Imported
 * files match only that bare filter, so any other filter or search hides them
 * rather than showing files that do not match it.
 */
export function driveTypeAlbum(
  state: Pick<DriveState, 'location' | 'search' | 'facets' | 'scope'>
): DriveMediaAlbum | undefined {
  const { location, search, facets } = state;
  if (location.kind !== 'tab' || location.tab !== 'owned') return undefined;
  // A non-default scope (attachments, search all) is a filter too.
  if (state.scope !== 'default') return undefined;
  if (search.trim()) return undefined;
  const active = Object.entries(facets).filter(
    ([, values]) => (values?.length ?? 0) > 0
  );
  if (active.length !== 1) return undefined;
  const [[id, values]] = active as [[string, string[]]];
  if (id !== 'type' || values.length !== 1) return undefined;
  return ALBUM_FACETS[values[0] as string];
}
