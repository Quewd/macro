import { shownQuewdFolder } from '@app/features/quewd-data/sounds-open';
import {
  type FacetSelection,
  normalizeFacetSelection,
} from '@app/features/soup';
import {
  createSearchParams,
  type SplitNavigateOptions,
  useNavigate,
  useParams,
  useRouteState,
} from '@app/lib/split-router';
import { driveSplitRoute } from '@app/routes/routes';
import { useEntryState } from '@components/app/split-layout/entry-state';
import { fireAndForget } from '@core/util/fireAndForget';
import deepEqual from 'fast-deep-equal';
import {
  type Accessor,
  batch,
  createEffect,
  createMemo,
  createSignal,
  on,
  onMount,
  type Setter,
  untrack,
} from 'solid-js';
import type { DriveLocation, DriveState } from '../core/types';
import { driveDestination } from '../drive-route-navigation';
import {
  type DriveRouteParams,
  driveDocumentFromParams,
  driveLocationFromParams,
} from './drive-route';
import { type DriveSearchParams, driveSearch } from './drive-search';
import { linkImportedFolderToAddress } from './imported-folder-address';
import {
  batchAddressWrites,
  linkSideViewToAddress,
  shownSideView,
} from './side-view-address';

type NavigationOptions = Pick<SplitNavigateOptions, 'replace'>;

/** URL-owned Drive selection and the one-time legacy launch-facet handoff. */
export function createDriveRouteState(
  initialFacets: Accessor<FacetSelection | undefined>
) {
  const params = useParams<DriveRouteParams>();
  const navigate = useNavigate();
  const routeState = useRouteState(driveSplitRoute);
  const [search, setSearch] = createSearchParams(driveSearch);
  const location = createMemo(() => driveLocationFromParams(params));
  const seed = normalizeFacetSelection(initialFacets());
  const [seeding, setSeeding] = createSignal(
    Object.keys(search.facets).length === 0 && Object.keys(seed).length > 0
  );
  const facets = () => (seeding() ? seed : search.facets);
  // Leaving an imported folder for Media changes both fields at once: one
  // history step, so Back returns to the folder, not a blank root.
  const writeAddress = batchAddressWrites<{ imported: string; view: string }>(
    (patch) =>
      setSearch(
        { ...untrack(() => ({ ...search })), ...patch },
        { mode: 'replace', history: 'push' }
      )
  );
  linkImportedFolderToAddress({
    read: () => search.imported,
    write: (imported) => writeAddress({ imported }),
  });
  linkSideViewToAddress({
    read: () => search.view,
    write: (view) => writeAddress({ view }),
  });
  onMount(() => {
    if (!seeding()) return;
    batch(() => {
      setSearch({ facets: seed }, { history: 'replace' });
      setSeeding(false);
    });
  });

  return {
    location,
    selection: () => ({
      location: location(),
      scope: search.scope,
      sort: search.sort,
      facets: facets(),
      imported: search.imported,
      rootView: search.root,
    }),
    setSearch,
    navigate(
      location: DriveLocation,
      search: DriveSearchParams,
      options: NavigationOptions = {}
    ) {
      fireAndForget(
        navigate(driveDestination(location), {
          ...options,
          search: {
            drive: driveSearch.serialize(search, {
              defaults: driveSearch.defaults,
            }),
          },
        }),
        'drive-view'
      );
    },
    replaceLocationPreservingDetail(nextLocation: DriveLocation) {
      const document = driveDocumentFromParams(params);
      fireAndForget(
        navigate(driveDestination(nextLocation, document), {
          replace: true,
          search: {
            drive: driveSearch.serialize(search, {
              defaults: driveSearch.defaults,
            }),
          },
          state: routeState(),
        }),
        'drive-view'
      );
    },
  };
}
export type DriveRouteState = ReturnType<typeof createDriveRouteState>;

const routeSearch = ({
  scope,
  sort,
  facets,
  rootView,
}: DriveState): DriveSearchParams => ({
  scope,
  sort,
  facets: normalizeFacetSelection(facets),
  commentId: '',
  // Read, not followed: the folder's own effect keeps the address in step.
  imported: untrack(shownQuewdFolder),
  // The Projects and Clients lists have their own address, so Back leaves them.
  root: rootView,
  // Read, not followed, as `imported`: Recordings, Media… have their own address.
  view: untrack(shownSideView),
});

/** Restored entry state supplies UI state; the current URL always wins selection. */
export function createDriveViewState(
  route: DriveRouteState,
  onRouteChange: () => void
) {
  const [saved, setSaved] = useEntryState<DriveState>('drive.view.v2', {
    default: {
      ...route.selection(),
      search: '',
      expandedFolderIds: [],
      favoritesOpen: false,
      databasesOpen: true,
      rootOpen: false,
      rootView: 'categories',
    },
  });
  // Favorites, Projects and every folder start closed on every visit, and the
  // Assets root starts on the category landing: a restored entry keeps
  // everything but what was open.
  const restored = untrack(saved);
  if (
    restored.expandedFolderIds.length ||
    restored.favoritesOpen ||
    restored.rootOpen ||
    restored.rootView !== 'categories'
  )
    setSaved((entry) => ({
      ...entry,
      expandedFolderIds: [],
      favoritesOpen: false,
      rootOpen: false,
      rootView: 'categories',
    }));
  const value = (): DriveState => ({ ...saved(), ...route.selection() });
  const update = (next: DriveState, options: NavigationOptions = {}) => {
    const previous = value();
    setSaved(() => next);
    if (!deepEqual(next.location, previous.location)) {
      route.navigate(next.location, routeSearch(next), options);
    } else if (!deepEqual(routeSearch(next), routeSearch(previous))) {
      route.setSearch(routeSearch(next), {
        mode: 'replace',
        history: options.replace ? 'replace' : 'push',
      });
    }
    return next;
  };
  const setValue: Setter<DriveState> = (next) =>
    update(typeof next === 'function' ? next(value()) : next);

  createEffect(
    on(
      route.selection,
      (selection) => {
        const current = saved();
        const locationChanged = !deepEqual(
          current.location,
          selection.location
        );
        if (
          !locationChanged &&
          deepEqual(
            routeSearch(current),
            routeSearch({ ...current, ...selection })
          )
        )
          return;
        setSaved({
          ...current,
          ...selection,
          search: locationChanged ? '' : current.search,
        });
        onRouteChange();
      },
      { defer: true }
    )
  );

  return { value, setValue, update };
}
