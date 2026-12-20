import type { NativeHit } from '@app/features/quewd-data/assets-search-bar';
import {
  setSearchFacets,
  setSearchType,
} from '@app/features/quewd-data/assets-search-state';
import { libraryTypeFor } from '@app/features/quewd-data/library-filter';
import type { EntityData } from '@entity';
import { createEffect, onCleanup } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import {
  matchSearchCandidates,
  type SearchCandidate,
} from '../../core/search-suggestions';
import { folderToProjectEntity } from './use-drive-display-items';

/** The app's own items offered under the search box. */
const NATIVE_SUGGEST_MAX = 6;

/** The folder an item sits in, by name, as Drive's suggestions show it. */
function placeOf(entity: EntityData, folderName: Map<string, string>) {
  const parent = 'projectId' in entity ? entity.projectId : undefined;
  return typeof parent === 'string' ? folderName.get(parent) : undefined;
}

/**
 * The search box's own suggestions, the same on every screen: folder names at
 * once, then what the app's search of all of Assets finds for the words still
 * being typed (`source.suggest`), read apart from the list so the page stays
 * put until Enter.
 */
export function useAssetsSearchNative(): {
  hits: (query: string) => NativeHit[];
  open: (hit: NativeHit) => void;
  suggest: (query: string) => void;
} {
  const { state, sidebar, actions, source } = useDriveView();

  const matches = (query: string) => {
    const folders: SearchCandidate<EntityData>[] = sidebar
      .folders()
      .map((folder) => ({
        id: folder.id,
        name: folder.name,
        isFolder: true,
        item: folderToProjectEntity(folder),
      }));
    const named = matchSearchCandidates(query, folders, NATIVE_SUGGEST_MAX);
    const seen = new Set(named.map((match) => match.id));
    const found = (source.suggest?.items() ?? [])
      .filter((entity) => !seen.has(entity.id))
      .map((entity) => ({
        id: entity.id,
        name: entity.name,
        isFolder: entity.type === 'project',
        item: entity,
      }));
    const folderName = new Map(
      sidebar.folders().map((folder) => [folder.id, folder.name])
    );
    return [...named, ...found]
      .slice(0, NATIVE_SUGGEST_MAX)
      .map((match): NativeHit => ({
        id: match.id,
        name: match.name,
        isFolder: match.isFolder,
        entity: match.item,
        place: placeOf(match.item, folderName),
      }));
  };

  return {
    hits: matches,
    suggest: (query) => source.suggest?.setText(query),
    // The picked row carries its item: closing the panel clears the
    // suggestions, so a lookup by id afterwards would find nothing.
    open: (hit) => {
      if (!hit.entity) return;
      actions.openEntity(hit.entity);
      if (hit.isFolder) state.setSearch('');
    },
  };
}

/**
 * The controls menu's Type and Modified filters (Filter files) reach the
 * library search too, on every screen: its suggestions and its results.
 */
export function useLibrarySearchFilters() {
  const { state } = useDriveView();
  createEffect(() => {
    const { type, modified } = state.value().facets;
    setSearchFacets({ type, modified });
    setSearchType(libraryTypeFor(type));
  });
  onCleanup(() => {
    setSearchFacets({});
    setSearchType(undefined);
  });
}
