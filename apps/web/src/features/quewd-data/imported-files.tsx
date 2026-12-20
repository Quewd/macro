import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { EntityRowIcon } from '@entity';
import {
  type QueryClient,
  queryOptions,
  useQuery,
  useQueryClient,
} from '@tanstack/solid-query';
import { Button, cn, Spinner } from '@ui';
import { FolderFilledIcon as FolderFillIcon, FolderIcon } from '@ui/icons';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  Show,
  Switch,
} from 'solid-js';
import {
  AlbumGlyph,
  albumBadge,
} from '../drive-view/components/redesign/album-glyph';
import { DriveContentSkeleton } from '../drive-view/components/redesign/drive-empty-state';
import { DriveSectionLoadMore } from '../drive-view/components/redesign/drive-section-load-more';
import {
  driveKindExtensionBadge,
  driveKindLabel,
} from '../drive-view/components/redesign/kind-label';
import { driveItemKind } from '../drive-view/core/drive-items';
import type { DriveMediaAlbum } from '../drive-view/core/drive-media-albums';
import { DriveThumbnail } from '../drive-view/thumbnails/drive-thumbnail';
import type { ItemSource } from './imported-actions';
import {
  folderTarget,
  ImportedEditDialogs,
  ImportedItemMenu,
} from './imported-edit-ui';
import type { EditTarget } from './imported-edits';
import {
  ImportedColumns,
  type ImportedLayout,
  ImportedRow,
  ImportedSelectionBar,
  PRESS_MOTION,
  rowActions,
  selectedLook,
} from './imported-list';
import { quewdFileAsEntity } from './imported-media';
import {
  importedSelected,
  isImportedSelected,
  setImportedOrder,
} from './imported-selection';
import { downloadImportedFolder } from './imported-shelf';
import { importedSort, sortQuewdFiles } from './imported-sort';
import { compareNames, type QuewdFile, type QuewdItem, toFile } from './model';
import { downloadQuewdFile, openQuewdFile } from './open-file';
import { useQuewdFiles, useQuewdItems } from './queries';
import { openQuewdFolder, quewdFolderId } from './sounds-open';

/** Tiles drawn at a time; "Load more" adds the next page. Never thousands at once. */
export const IMPORTED_PAGE_SIZE = 48;

const downloadFile = (file: QuewdFile) => () =>
  fireAndForget(
    downloadQuewdFile(file).then((ok) => {
      if (!ok) toast.failure(t('drive.fileNotOpened'));
    }),
    'quewd-download'
  );

const previewFile = (file: QuewdFile, siblings?: readonly QuewdFile[]) => () =>
  fireAndForget(openQuewdFile(file, siblings), 'quewd-folder');

/** A page of a long list: the first `IMPORTED_PAGE_SIZE`, then more on request. */
export function createPaged<T>(
  list: () => readonly T[],
  subject: () => unknown = () => undefined
) {
  const [pages, setPages] = createSignal(1);
  // Another subject (folder or album) starts again at its first page. The
  // same list growing or refetching keeps the pages already shown.
  createEffect(on(subject, () => setPages(1), { defer: true }));
  const shown = createMemo(() => list().slice(0, pages() * IMPORTED_PAGE_SIZE));
  return {
    shown,
    hasMore: () => shown().length < list().length,
    more: () => setPages((n) => n + 1),
  };
}

export function PagedFooter(props: {
  section: string;
  paged: ReturnType<typeof createPaged>;
}) {
  return (
    <DriveSectionLoadMore
      section={props.section}
      hasMore={props.paged.hasMore()}
      loading={false}
      failed={false}
      onLoadMore={props.paged.more}
    />
  );
}

/** What an imported list shows until it can be trusted: loading, or failed with a retry. */
export function ImportedLoadNote(props: {
  ready: boolean;
  error: boolean;
  retry: () => void;
}) {
  return (
    <Switch>
      <Match when={props.ready}>{null}</Match>
      <Match when={props.error}>
        <div
          role="alert"
          class="flex items-center gap-2 px-4 py-3 text-xs text-ink-muted"
        >
          <span>{t('drive.loadFailed')}</span>
          <Button variant="secondary" size="sm" onClick={props.retry}>
            {t('drive.tryAgain')}
          </Button>
        </div>
      </Match>
      <Match when={true}>
        <div
          role="status"
          class="flex items-center gap-2 px-4 py-3 text-xs text-ink-muted"
        >
          <Spinner size="sm" decorative />
          <span>{t('drive.loadingFiles')}</span>
        </div>
      </Match>
    </Switch>
  );
}

const glyph = (file: QuewdFile, class_?: string) => (
  <EntityRowIcon entity={quewdFileAsEntity(file)} class={class_} />
);

/** An imported file as a Media-album tile: the same look as an owned tile. */
export function QuewdMediaTile(props: {
  file: QuewdFile;
  /** The files a step away in the viewer: the list this one is shown in. */
  siblings?: readonly QuewdFile[];
  album: DriveMediaAlbum;
  class?: string;
}) {
  const entity = () => quewdFileAsEntity(props.file);
  const kind = () => driveItemKind(entity());
  return (
    <button
      type="button"
      data-quewd-tile={props.file.id}
      onClick={() =>
        fireAndForget(openQuewdFile(props.file, props.siblings), 'quewd-media')
      }
      class={cn(
        'group/tile flex min-w-0 flex-col overflow-hidden rounded-xl text-left',
        'transition-colors not-touch:hover:bg-hover',
        'focus-visible:outline-2 focus-visible:outline-accent',
        props.class
      )}
    >
      <div class="relative flex h-24 w-full items-center justify-center overflow-hidden rounded-t-xl border-b border-edge-muted/60 bg-ink/[0.03]">
        <DriveThumbnail
          quewdFile={props.file}
          fallback={
            <div class="flex size-12 flex-col items-center justify-center rounded-xl border border-edge-muted/80 bg-surface/90 shadow-xs transition-transform duration-150 group-hover/tile:scale-105">
              <span class="size-6">
                <AlbumGlyph album={props.album} kindIcon={glyph(props.file)} />
              </span>
            </div>
          }
        />
        <span class="absolute right-2 bottom-1.5 rounded-md border border-edge-muted/80 bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted">
          {albumBadge(
            props.album,
            entity().fileType,
            driveKindExtensionBadge(kind(), entity().fileType)
          )}
        </span>
      </div>
      <span class="min-w-0 truncate px-2 py-1.5 text-xs font-medium text-ink">
        {props.file.name}
      </span>
    </button>
  );
}

/** An imported file as an Assets grid card (same card as an owned file). */
export function QuewdFileCard(props: {
  file: QuewdFile;
  siblings?: readonly QuewdFile[];
}) {
  const entity = () => quewdFileAsEntity(props.file);
  const kind = () => driveItemKind(entity());
  return (
    <ImportedItemMenu
      target={() => fileTarget(props.file)}
      source={() => fileSource(props.file)}
    >
      <div
        role="gridcell"
        tabIndex={0}
        data-quewd-card={props.file.id}
        data-selected={isImportedSelected(props.file.id) ? '' : undefined}
        aria-selected={isImportedSelected(props.file.id)}
        title={props.file.name}
        class={cn(
          'group/card relative z-[1] flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl select-none transition-[background-color,transform] duration-100 ease-out',
          PRESS_MOTION,
          selectedLook(props.file.id)
        )}
        {...rowActions(
          props.file.id,
          previewFile(props.file, props.siblings),
          previewFile(props.file, props.siblings)
        )}
      >
        <div class="relative flex h-28 w-full items-center justify-center overflow-hidden border-b border-edge-muted/60 bg-ink/[0.03]">
          <DriveThumbnail
            quewdFile={props.file}
            fallback={
              <div class="flex size-14 flex-col items-center justify-center rounded-xl border border-edge-muted/80 bg-surface/90 shadow-xs transition-transform duration-150 group-hover/card:scale-105">
                <span class="size-7">{glyph(props.file)}</span>
              </div>
            }
          />
          <span class="absolute right-2.5 bottom-2 rounded-md border border-edge-muted/80 bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted">
            {driveKindExtensionBadge(kind(), entity().fileType)}
          </span>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5 p-3">
          <div class="line-clamp-2 min-h-[2.25rem] text-sm leading-snug font-medium text-ink">
            {props.file.name}
          </div>
          <span class="truncate text-[11px] text-ink-muted">
            {driveKindLabel(kind())}
          </span>
        </div>
      </div>
    </ImportedItemMenu>
  );
}

export function QuewdFolderCard(props: {
  id: string;
  name: string;
  onOpen?: (id: string) => void;
}): JSX.Element {
  const open = () => (props.onOpen ?? openQuewdFolder)(props.id);
  const client = useQueryClient();
  return (
    <ImportedItemMenu
      target={() => folderTarget(client, props.id, props.name)}
      source={() => folderSource(client, props.id, props.name)}
    >
      <div
        role="gridcell"
        tabIndex={0}
        data-quewd-folder-card={props.id}
        data-selected={isImportedSelected(props.id) ? '' : undefined}
        aria-selected={isImportedSelected(props.id)}
        title={props.name}
        class={cn(
          'group/card relative z-[1] flex h-14 min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-edge-muted/70 px-3.5 select-none',
          'transition-[background-color,transform] duration-100 ease-out',
          'focus-visible:outline-2 focus-visible:outline-accent',
          PRESS_MOTION,
          selectedLook(props.id)
        )}
        {...rowActions(props.id, open)}
      >
        <span class="flex size-8 shrink-0 items-center justify-center transition-transform duration-150 not-touch:group-hover/card:scale-110 motion-reduce:transition-none">
          <Show
            when={isImportedSelected(props.id)}
            fallback={
              <FolderIcon class="size-6 text-ink-muted" aria-hidden="true" />
            }
          >
            <FolderFillIcon class="size-6 text-accent" aria-hidden="true" />
          </Show>
        </span>
        <span class="block truncate text-sm leading-5 font-medium text-ink">
          {props.name}
        </span>
      </div>
    </ImportedItemMenu>
  );
}

/** An imported folder as a List row. */
export function QuewdFolderRow(props: {
  id: string;
  name: string;
  onOpen: (id: string) => void;
  layout?: ImportedLayout;
  location?: { label: string; open: () => void };
}) {
  const client = useQueryClient();
  const created = useFolderCreated(() => props.id);
  return (
    <ImportedItemMenu
      target={() => folderTarget(client, props.id, props.name)}
      source={() => folderSource(client, props.id, props.name)}
    >
      <ImportedRow
        mark="data-quewd-folder-row"
        id={props.id}
        name={props.name}
        folder
        layout={props.layout}
        location={props.location}
        typeLabel={t('drive.importedFolderKind')}
        created={created()}
        target={() => folderTarget(client, props.id, props.name)}
        source={() => folderSource(client, props.id, props.name)}
        download={() =>
          fireAndForget(
            downloadImportedFolder(props.id, props.name),
            'quewd-folder-zip'
          )
        }
        open={() => props.onOpen(props.id)}
      />
    </ImportedItemMenu>
  );
}

/** An imported file as a List row. */
export function QuewdFileRow(props: {
  file: QuewdFile;
  siblings?: readonly QuewdFile[];
  layout?: ImportedLayout;
  location?: { label: string; open: () => void };
}) {
  return (
    <ImportedItemMenu
      target={() => fileTarget(props.file)}
      source={() => fileSource(props.file)}
    >
      <ImportedRow
        mark="data-quewd-file-row"
        id={props.file.id}
        name={props.file.name}
        icon={glyph(props.file, 'size-6 shrink-0')}
        created={props.file.created}
        source={() => fileSource(props.file)}
        typeLabel={quewdTypeLabel(props.file)}
        layout={props.layout}
        location={props.location}
        target={() => fileTarget(props.file)}
        open={previewFile(props.file, props.siblings)}
        preview={previewFile(props.file, props.siblings)}
        download={downloadFile(props.file)}
      />
    </ImportedItemMenu>
  );
}

/**
 * When a folder was made, or imported, read from the folder list as it loads
 * and changes: the row shows the date as soon as the list has it.
 */
const folderCreatedOptions = (id: string) =>
  queryOptions({
    queryKey: ['quewd', 'items', 'folder'],
    // Reads the list another part of the page loads; never asks for it.
    enabled: false,
    select: (rows: QuewdItem[]) => {
      const meta = rows.find((folder) => folder.quewdId === id)?.metadata;
      const at = meta?.createdAt ?? meta?.importedAt;
      return typeof at === 'string' ? at : null;
    },
  });

const useFolderCreated = (id: () => string) => {
  const query = useQuery(() => folderCreatedOptions(id()));
  return () => query.data ?? undefined;
};

/** An imported file as Ask iQ, Share and Information see it. */
const fileSource = (file: QuewdFile): ItemSource => ({
  kind: 'file',
  id: file.id,
  name: file.name,
  file,
  typeLabel: quewdTypeLabel(file),
});

/** An imported folder as Ask iQ and Information see it. */
const folderSource = (
  client: QueryClient,
  id: string,
  name: string
): ItemSource => {
  const target = folderTarget(client, id, name);
  return { kind: 'folder', id, name: target.name, path: target.path };
};

/** An imported file as Rename and Move see it. */
const fileTarget = (file: QuewdFile): EditTarget => ({
  quewdId: file.id,
  kind: 'file',
  name: file.name,
  folderId: file.folderId,
});

/** What kind of file it is, in the words the rows show. */
export const quewdTypeLabel = (file: QuewdFile) =>
  driveKindLabel(driveItemKind(quewdFileAsEntity(file)));

/**
 * The contents of one imported folder in the main Assets area: its subfolders
 * and files as the same grid cards owned files use, a page at a time so a
 * folder of thousands never draws thousands of tiles.
 */
export function QuewdFolderView(props: { mode?: 'grid' | 'list' }) {
  const client = useQueryClient();
  const list = () => props.mode === 'list';
  const folders = useQuewdItems('folder');
  const files = useQuewdFiles(() => {
    const folderId = quewdFolderId();
    return folderId ? { folderId } : undefined;
  });
  const ready = () => folders.ready() && files.ready();
  const failed = () => !ready() && (folders.error() || files.error());
  const retry = () => {
    folders.retry();
    files.retry();
  };
  const node = createMemo(() => {
    const id = quewdFolderId();
    if (!id || !ready()) return undefined;
    // Only this folder's own rows are read, not the whole library tree.
    const self = folders.items().find((f) => f.quewdId === id);
    const children = folders
      .items()
      .filter((f) => {
        if (typeof f.metadata.parentId === 'string')
          return f.metadata.parentId === id;
        // A row without a parent id sits under the folder its path names.
        const path = f.metadata.path;
        const selfPath = self?.metadata.path;
        return (
          typeof path === 'string' &&
          typeof selfPath === 'string' &&
          path.startsWith(`${selfPath}/`) &&
          !path.slice(selfPath.length + 1).includes('/')
        );
      })
      .map((f) => ({
        id: f.quewdId,
        name: typeof f.metadata.name === 'string' ? f.metadata.name : f.quewdId,
      }))
      .sort(compareNames);
    const own = files
      .items()
      .filter((f) => f.metadata.folderId === id)
      .map(toFile);
    return {
      name: typeof self?.metadata.name === 'string' ? self.metadata.name : id,
      children,
      files: own,
    };
  });
  // Folders keep name order (turned round with a name sort); files follow
  // the chosen column, in grid and list alike.
  const sortedFolders = () => {
    const children = node()?.children ?? [];
    const sort = importedSort();
    return sort.by === 'name' && sort.dir === 'desc'
      ? [...children].reverse()
      : children;
  };
  const sortedFiles = createMemo(() =>
    sortQuewdFiles(node()?.files ?? [], importedSort(), quewdTypeLabel)
  );
  const pagedFiles = createPaged(sortedFiles, quewdFolderId);
  createEffect(() =>
    setImportedOrder([
      ...sortedFolders().map((folder) => folder.id),
      ...pagedFiles.shown().map((file) => file.id),
    ])
  );
  const targetOf = (id: string): EditTarget | undefined => {
    const folder = node()?.children.find((child) => child.id === id);
    if (folder) return folderTarget(client, folder.id, folder.name);
    const file = node()?.files.find((other) => other.id === id);
    return file ? fileTarget(file) : undefined;
  };
  const sourceOf = (id: string): ItemSource | undefined => {
    const folder = node()?.children.find((child) => child.id === id);
    if (folder) return folderSource(client, folder.id, folder.name);
    const file = node()?.files.find((other) => other.id === id);
    return file ? fileSource(file) : undefined;
  };
  const empty = () => {
    const n = node();
    return !n || (n.children.length === 0 && n.files.length === 0);
  };
  return (
    <div
      class="size-full overflow-y-auto p-4 touch:pt-[calc(var(--mobile-content-inset-top)+1rem)] touch:pb-[calc(var(--safe-bottom,0px)+5rem)]"
      data-quewd-folder-view={quewdFolderId()}
    >
      <ImportedEditDialogs />
      <Show when={importedSelected().size > 0}>
        <div class="mb-3 flex min-h-12 items-center justify-end gap-2">
          <ImportedSelectionBar
            targetOf={targetOf}
            sourceOf={sourceOf}
            downloadOf={(id) => {
              const file = node()?.files.find((other) => other.id === id);
              return file ? downloadFile(file) : undefined;
            }}
          />
        </div>
      </Show>
      <Show
        when={ready()}
        fallback={
          <Show
            when={failed()}
            fallback={<DriveContentSkeleton mode={props.mode ?? 'grid'} />}
          >
            <ImportedLoadNote ready={false} error={true} retry={retry} />
          </Show>
        }
      >
        <Show when={list()}>
          <div role="table" data-imported-list="">
            <ImportedColumns />
            <For each={sortedFolders()}>
              {(c) => (
                <QuewdFolderRow
                  id={c.id}
                  name={c.name}
                  onOpen={openQuewdFolder}
                />
              )}
            </For>
            <For each={pagedFiles.shown()}>
              {(file) => <QuewdFileRow file={file} siblings={sortedFiles()} />}
            </For>
            <Show when={empty()}>
              <p
                data-imported-empty=""
                class="border-b border-edge-muted/60 px-4 py-10 text-center text-sm text-ink-muted"
              >
                {t('drive.importedEmptyFolder')}
              </p>
            </Show>
            <PagedFooter
              section={node()?.name ?? t('drive.filesSection')}
              paged={pagedFiles}
            />
          </div>
        </Show>
        <Show when={!list()}>
          <Show
            when={!empty()}
            fallback={
              <p class="py-10 text-center text-sm text-ink-muted">
                {t('drive.importedEmptyFolder')}
              </p>
            }
          >
            <Show when={sortedFolders().length > 0}>
              <section class="mb-6">
                <h2 class="mb-2.5 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  {t('drive.folders')}
                </h2>
                <div class="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5">
                  <For each={sortedFolders()}>
                    {(c) => <QuewdFolderCard id={c.id} name={c.name} />}
                  </For>
                </div>
              </section>
            </Show>
            <Show when={(node()?.files.length ?? 0) > 0}>
              <section>
                <div class="mb-2.5 flex items-center justify-between">
                  <h2 class="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    {node()?.name}
                  </h2>
                  <span class="text-xs tabular-nums text-ink-subtle">
                    {node()?.files.length}
                  </span>
                </div>
                <div class="grid grid-cols-[repeat(auto-fill,minmax(216px,1fr))] gap-3">
                  <For each={pagedFiles.shown()}>
                    {(file) => (
                      <QuewdFileCard file={file} siblings={sortedFiles()} />
                    )}
                  </For>
                </div>
                <PagedFooter section={node()?.name ?? ''} paged={pagedFiles} />
              </section>
            </Show>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
