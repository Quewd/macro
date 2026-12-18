import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { EntityRowIcon } from '@entity';
import FolderIcon from '@icon/system/regular/folder.svg';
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
import { DriveThumbnail } from '../drive-view/thumbnails/drive-thumbnail';
import {
  QUEWD_SEARCH_TYPES,
  type QuewdSearchHit,
  type QuewdSearchType,
  quewdDrive,
} from './drive-api';
import { ImportedEditDialogs, ImportedItemMenu } from './imported-edit-ui';
import type { EditTarget } from './imported-edits';
import { quewdTypeLabel } from './imported-files';
import { quewdFileAsEntity } from './imported-media';
import { formatFileSize } from './imported-sort';
import { type QuewdFile, type QuewdItem, toFile } from './model';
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
}) {
  const [settled, setSettled] = createSignal(props.query.trim());
  createEffect(() => {
    const next = props.query.trim();
    const wait = setTimeout(() => setSettled(next), SETTLE_MS);
    onCleanup(() => clearTimeout(wait));
  });
  const [type, setType] = createSignal<QuewdSearchType>();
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
  const hits = createMemo(() => [...(search.data?.results ?? []), ...more()]);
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
          <ul class="flex flex-col" aria-label={t('drive.searchResults')}>
            <For each={hits()}>
              {(hit) => (
                <SearchRow
                  hit={hit}
                  onOpen={() => open(hit)}
                  onPath={() => goTo(placeOf(hit, folders))}
                />
              )}
            </For>
          </ul>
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

/** A search answer as Rename and Move see it. */
function searchTarget(hit: QuewdSearchHit): EditTarget {
  const text = (key: string) => {
    const value = hit.metadata[key];
    return typeof value === 'string' && value ? value : undefined;
  };
  return {
    quewdId: hit.quewdId,
    kind: hit.kind,
    name: text('name') ?? '',
    folderId: hit.kind === 'file' ? text('folderId') : undefined,
    path: hit.kind === 'folder' ? text('path') : undefined,
  };
}

function SearchRow(props: {
  hit: QuewdSearchHit;
  onOpen: () => void;
  onPath: () => void;
}) {
  const file = (): QuewdFile | undefined =>
    props.hit.kind === 'file'
      ? toFile({ ...props.hit, kind: 'file' })
      : undefined;
  const name = () => str(props.hit.metadata.name) ?? props.hit.quewdId;
  const path = () => shownPath(props.hit);
  return (
    <li
      class="flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 not-touch:hover:bg-hover/60"
      data-quewd-search-hit={props.hit.quewdId}
      data-kind={props.hit.kind}
    >
      <ImportedItemMenu target={() => searchTarget(props.hit)}>
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-accent"
          title={name()}
          onClick={() => props.onOpen()}
        >
          <span class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-ink/[0.04]">
            <Show
              when={file()}
              fallback={
                <FolderIcon class="size-5 text-ink" aria-hidden="true" />
              }
            >
              {(f) => (
                <DriveThumbnail
                  quewdFile={f()}
                  fallback={
                    <EntityRowIcon
                      entity={quewdFileAsEntity(f())}
                      class="size-5"
                    />
                  }
                />
              )}
            </Show>
          </span>
          <span class="flex min-w-0 flex-col">
            <span class="truncate text-sm text-ink">{name()}</span>
            <span class="truncate text-xs text-ink-muted">
              {file()
                ? `${quewdTypeLabel(file()!)} · ${formatFileSize(file()!.size)}`
                : t('drive.importedFolderKind')}
            </span>
          </span>
        </button>
      </ImportedItemMenu>
      <Show when={path()}>
        <button
          type="button"
          data-quewd-search-path=""
          class="max-w-[45%] shrink truncate rounded-sm text-right text-xs text-ink-muted not-touch:hover:text-ink not-touch:hover:underline focus-visible:outline-2 focus-visible:outline-accent"
          title={path()}
          onClick={() => props.onPath()}
        >
          {path()}
        </button>
      </Show>
    </li>
  );
}
