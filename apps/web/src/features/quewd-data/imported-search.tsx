import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { useQuery, useQueryClient } from '@tanstack/solid-query';
import { Button, cn, Spinner } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js';
import {
  passesWhen,
  searchType,
  searchWhen,
  setSearchType,
} from './assets-search-state';
import {
  QUEWD_SEARCH_TYPES,
  type QuewdSearchHit,
  type QuewdSearchType,
  quewdDrive,
} from './drive-api';
import { ImportedEditDialogs } from './imported-edit-ui';
import { QuewdFileRow, QuewdFolderRow } from './imported-files';
import { ImportedColumns } from './imported-list';
import { type QuewdItem, toFile } from './model';
import { openQuewdFile } from './open-file';
import { openQuewdFolder, setAssetsFoldersOpen } from './sounds-open';

const TYPE_LABEL = {
  video: 'drive.searchTypeVideo',
  image: 'drive.searchTypeImage',
  audio: 'drive.searchTypeAudio',
  document: 'drive.searchTypeDocument',
  folder: 'drive.searchTypeFolder',
} as const satisfies Record<QuewdSearchType, string>;

/** A search is run once the words have rested this long. */
const SETTLE_MS = 200;

/** Whether the Assets search box holds enough to search the library. */
export const searchesLibrary = (query: string) => query.trim().length >= 2;

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/**
 * The folder a hit sits in: a file's folder, a folder's parent. A folder
 * row without a parent id names its parent by path.
 */
const placeOf = (hit: QuewdSearchHit, folders: () => QuewdItem[]) => {
  if (hit.kind === 'file') return str(hit.metadata.folderId);
  const parent = str(hit.metadata.parentId);
  if (parent) return parent;
  const above = (hit.path ?? '').split('/').slice(0, -1).join('/');
  if (!above) return undefined;
  return folders().find((folder) => folder.metadata.path === above)?.quewdId;
};

/** Where a hit sits, as the path a person reads: "Clients / davidhuston". */
const shownPath = (hit: QuewdSearchHit) => {
  const path = hit.path ?? '';
  // A folder's path ends in its own name: show where it sits, not itself.
  const where =
    hit.kind === 'folder' ? path.split('/').slice(0, -1).join('/') : path;
  return where.split('/').filter(Boolean).join(' / ');
};

/**
 * The whole library searched on the server: folders first, then files, each
 * with its picture, name, type, size and folder. One click opens it; a click
 * on the folder path opens that folder with the tree open to it.
 */
export function QuewdSearchView(props: {
  query: string;
  /** The search is over: a folder was opened from it. */
  onLeave: () => void;
  /** A second section: matches among what was uploaded in the app. */
  uploads?: JSX.Element;
  /** The type chips above the list: a phone has no search bar with filters. */
  typeChips?: boolean;
}) {
  const [settled, setSettled] = createSignal(props.query.trim());
  createEffect(() => {
    const next = props.query.trim();
    const wait = setTimeout(() => setSettled(next), SETTLE_MS);
    onCleanup(() => clearTimeout(wait));
  });
  const type = searchType;
  const setType = setSearchType;
  const client = useQueryClient();
  const folders = () =>
    client.getQueryData<QuewdItem[]>(['quewd', 'items', 'folder']) ?? [];
  const [more, setMore] = createSignal<QuewdSearchHit[]>([]);
  const [cursor, setCursor] = createSignal<string | null>();
  const [loadingMore, setLoadingMore] = createSignal(false);
  const search = useQuery(() => ({
    queryKey: ['quewd', 'search', settled(), type() ?? ''],
    queryFn: () => quewdDrive().search(settled(), type()),
    enabled: searchesLibrary(settled()),
    staleTime: 30_000,
  }));
  createEffect(() => {
    // A new answer starts the list again.
    setMore([]);
    setCursor(search.data?.nextCursor ?? null);
  });
  const hits = createMemo(() =>
    [...(search.data?.results ?? []), ...more()].filter((hit) =>
      passesWhen(hit, searchWhen())
    )
  );
  const files = createMemo(() =>
    hits()
      .filter((hit) => hit.kind === 'file')
      .map((hit) => toFile({ ...hit, kind: 'file' }))
  );
  const loadMore = async () => {
    const at = cursor();
    if (!at || loadingMore()) return;
    const [q, kind] = [settled(), type()];
    setLoadingMore(true);
    try {
      const page = await quewdDrive().search(q, kind, at);
      // The words or the type changed while it loaded: the page is not theirs.
      if (q !== settled() || kind !== type()) return;
      setMore((shown) => [...shown, ...page.results]);
      setCursor(page.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };
  const goTo = (folderId: string | undefined) => {
    if (!folderId) return;
    openQuewdFolder(folderId);
    // The tree opens down to it, the Assets section first.
    setAssetsFoldersOpen(true);
    props.onLeave();
  };
  const open = (hit: QuewdSearchHit) => {
    if (hit.kind === 'folder') return goTo(hit.quewdId);
    fireAndForget(
      openQuewdFile(toFile({ ...hit, kind: 'file' }), files()),
      'quewd-search'
    );
  };
  return (
    <div
      class="size-full overflow-y-auto p-4 touch:pt-[calc(var(--mobile-content-inset-top)+1rem)] touch:pb-[calc(var(--safe-bottom,0px)+5rem)]"
      data-quewd-search=""
    >
      <ImportedEditDialogs />
      <Show when={props.typeChips}>
        <div
          role="group"
          aria-label={t('drive.filterTypeLabel')}
          class="mb-3 flex flex-wrap gap-1.5"
        >
          <For each={QUEWD_SEARCH_TYPES}>
            {(kind) => (
              <button
                type="button"
                aria-pressed={type() === kind}
                class={cn(
                  'h-7 rounded-full border border-edge-muted px-3 text-xs text-ink-muted transition-colors not-touch:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent',
                  type() === kind && 'border-accent bg-accent/15 text-ink'
                )}
                onClick={() => setType(type() === kind ? undefined : kind)}
              >
                {t(TYPE_LABEL[kind])}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Switch>
        <Match when={search.isError}>
          <p class="text-xs text-ink-muted">{t('drive.searchFailed')}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => search.refetch()}
          >
            {t('drive.tryAgain')}
          </Button>
        </Match>
        <Match when={!search.data}>
          <div
            role="status"
            class="flex items-center gap-2 text-xs text-ink-muted"
          >
            <Spinner size="sm" decorative />
            <span>{t('drive.searching')}</span>
          </div>
        </Match>
        <Match when={hits().length === 0}>
          <p class="text-xs text-ink-muted">{t('drive.searchNothing')}</p>
        </Match>
        <Match when={true}>
          <div
            role="table"
            aria-label={t('drive.searchResults')}
            data-imported-list=""
          >
            <ImportedColumns sortable={false} location />
            <For each={hits()}>
              {(hit) => (
                <div
                  role="presentation"
                  class="contents"
                  data-quewd-search-hit={hit.quewdId}
                  data-kind={hit.kind}
                >
                  <Show
                    when={hit.kind === 'file'}
                    fallback={
                      <QuewdFolderRow
                        id={hit.quewdId}
                        name={str(hit.metadata.name) ?? hit.quewdId}
                        onOpen={() => open(hit)}
                        location={{
                          label: shownPath(hit),
                          open: () => goTo(placeOf(hit, folders)),
                        }}
                      />
                    }
                  >
                    <QuewdFileRow
                      file={toFile({ ...hit, kind: 'file' })}
                      siblings={files()}
                      location={{
                        label: shownPath(hit),
                        open: () => goTo(placeOf(hit, folders)),
                      }}
                    />
                  </Show>
                </div>
              )}
            </For>
          </div>
          <Show when={cursor()}>
            <Button
              variant="secondary"
              size="sm"
              class="mt-3"
              disabled={loadingMore()}
              onClick={() => fireAndForget(loadMore(), 'quewd-search')}
            >
              {t('drive.searchMore')}
            </Button>
          </Show>
        </Match>
      </Switch>
      <Show when={!type()}>{props.uploads}</Show>
    </div>
  );
}
