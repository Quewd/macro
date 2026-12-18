import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { EntityRowIcon } from '@entity';
import FolderIcon from '@icon/system/regular/folder.svg';
import { useQueryClient } from '@tanstack/solid-query';
import { Button, cn, Spinner } from '@ui';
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
import {
  folderTarget,
  ImportedEditDialogs,
  ImportedItemMenu,
  startNewFolder,
} from './imported-edit-ui';
import type { EditTarget } from './imported-edits';
import { quewdFileAsEntity } from './imported-media';
import {
  formatFileSize,
  type ImportedSort,
  importedSort,
  sortBy,
  sortQuewdFiles,
} from './imported-sort';
import { compareNames, type QuewdFile, toFile } from './model';
import { openQuewdFile } from './open-file';
import { useQuewdFiles, useQuewdItems } from './queries';
import { openQuewdFolder, quewdFolderId } from './sounds-open';

/** Tiles drawn at a time; "Load more" adds the next page. Never thousands at once. */
export const IMPORTED_PAGE_SIZE = 48;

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
    <ImportedItemMenu target={() => fileTarget(props.file)}>
      <div
        role="gridcell"
        tabIndex={0}
        data-quewd-card={props.file.id}
        title={props.file.name}
        class="group/card relative z-[1] flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl transition-colors select-none not-touch:hover:bg-hover"
        onClick={() =>
          fireAndForget(
            openQuewdFile(props.file, props.siblings),
            'quewd-folder'
          )
        }
        onKeyDown={(event) => {
          if (event.key === 'Enter')
            fireAndForget(
              openQuewdFile(props.file, props.siblings),
              'quewd-folder'
            );
        }}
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
    <ImportedItemMenu target={() => folderTarget(client, props.id, props.name)}>
      <div
        role="gridcell"
        tabIndex={0}
        data-quewd-folder-card={props.id}
        title={props.name}
        class="group/card relative z-[1] flex h-16 min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3.5 transition-colors select-none not-touch:hover:bg-hover"
        onClick={open}
        onKeyDown={(event) => {
          if (event.key === 'Enter') open();
        }}
      >
        <div class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-inset/70 text-ink">
          <FolderIcon class="size-4.5" />
        </div>
        <span class="block truncate text-sm leading-5 font-medium text-ink">
          {props.name}
        </span>
      </div>
    </ImportedItemMenu>
  );
}

const IMPORTED_ROW_CLASS =
  'flex h-11 w-full min-w-0 items-center gap-2.5 px-3 text-left text-sm -outline-offset-2 transition-colors not-touch:hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-accent';

/** An imported folder as a List row. */
export function QuewdFolderRow(props: {
  id: string;
  name: string;
  onOpen: (id: string) => void;
}) {
  const client = useQueryClient();
  return (
    <ImportedItemMenu target={() => folderTarget(client, props.id, props.name)}>
      <button
        type="button"
        data-quewd-folder-row={props.id}
        title={props.name}
        class={IMPORTED_ROW_CLASS}
        onClick={() => props.onOpen(props.id)}
      >
        <FolderIcon class="size-5 shrink-0" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate font-medium text-ink">
          {props.name}
        </span>
      </button>
    </ImportedItemMenu>
  );
}

/** An imported file as a List row. */
export function QuewdFileRow(props: {
  file: QuewdFile;
  siblings?: readonly QuewdFile[];
}) {
  return (
    <ImportedItemMenu target={() => fileTarget(props.file)}>
      <button
        type="button"
        data-quewd-file-row={props.file.id}
        title={props.file.name}
        class={IMPORTED_ROW_CLASS}
        onClick={() =>
          fireAndForget(
            openQuewdFile(props.file, props.siblings),
            'quewd-folder'
          )
        }
      >
        {glyph(props.file, 'size-5 shrink-0')}
        <span class="min-w-0 flex-1 truncate text-ink">{props.file.name}</span>
        <span class="w-20 shrink-0 truncate text-xs text-ink-muted">
          {quewdTypeLabel(props.file)}
        </span>
        <span class="w-16 shrink-0 text-right text-xs tabular-nums text-ink-muted">
          {formatFileSize(props.file.size)}
        </span>
      </button>
    </ImportedItemMenu>
  );
}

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

/** The List's column headings; a click sorts by that column, again turns it round. */
export function ImportedColumns() {
  const column = (by: ImportedSort['by'], label: string, class_: string) => {
    const sorted = () => importedSort().by === by;
    return (
      <button
        type="button"
        class={cn(
          'flex items-center gap-1 rounded-sm text-xs font-medium text-ink-muted not-touch:hover:text-ink focus-visible:outline-2 focus-visible:outline-accent',
          sorted() && 'text-ink',
          class_
        )}
        aria-label={t('drive.sortedBy', { column: label })}
        aria-sort={
          sorted()
            ? importedSort().dir === 'asc'
              ? 'ascending'
              : 'descending'
            : 'none'
        }
        onClick={() => sortBy(by)}
      >
        {label}
        <Show when={sorted()}>
          <span aria-hidden="true">
            {importedSort().dir === 'asc' ? '↑' : '↓'}
          </span>
        </Show>
      </button>
    );
  };
  return (
    <div
      role="group"
      data-imported-columns=""
      class="flex h-8 items-center gap-2.5 border-b border-edge-muted px-3"
    >
      <span class="size-5 shrink-0" />
      {column('name', t('drive.columnName'), 'min-w-0 flex-1')}
      {column('type', t('drive.columnType'), 'w-20 shrink-0')}
      {column('size', t('drive.columnSize'), 'w-16 shrink-0 justify-end')}
    </div>
  );
}

/**
 * The contents of one imported folder in the main Assets area: its subfolders
 * and files as the same grid cards owned files use, a page at a time so a
 * folder of thousands never draws thousands of tiles.
 */
export function QuewdFolderView(props: { mode?: 'grid' | 'list' }) {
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
  return (
    <div
      class="size-full overflow-y-auto p-4 touch:pt-[calc(var(--mobile-content-inset-top)+1rem)] touch:pb-[calc(var(--safe-bottom,0px)+5rem)]"
      data-quewd-folder-view={quewdFolderId()}
    >
      <ImportedEditDialogs />
      <div class="mb-3 flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => startNewFolder(quewdFolderId())}
        >
          {t('drive.newFolderInline')}
        </Button>
      </div>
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
        <Show
          when={node()}
          fallback={
            <p class="text-xs text-ink-muted">{t('drive.sideViewEmpty')}</p>
          }
        >
          {(n) => (
            <>
              <Show when={n().children.length > 0}>
                <section class="mb-6">
                  <h2 class="mb-2.5 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    {t('drive.folders')}
                  </h2>
                  <Show
                    when={list()}
                    fallback={
                      <div class="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5">
                        <For each={sortedFolders()}>
                          {(c) => <QuewdFolderCard id={c.id} name={c.name} />}
                        </For>
                      </div>
                    }
                  >
                    <For each={sortedFolders()}>
                      {(c) => (
                        <QuewdFolderRow
                          id={c.id}
                          name={c.name}
                          onOpen={openQuewdFolder}
                        />
                      )}
                    </For>
                  </Show>
                </section>
              </Show>
              <Show
                when={n().files.length > 0}
                fallback={
                  <Show when={n().children.length === 0}>
                    <p class="text-xs text-ink-muted">
                      {t('drive.sideViewEmpty')}
                    </p>
                  </Show>
                }
              >
                <section>
                  <div class="mb-2.5 flex items-center justify-between">
                    <h2 class="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                      {n().name}
                    </h2>
                    <span class="text-xs tabular-nums text-ink-subtle">
                      {n().files.length}
                    </span>
                  </div>
                  <Show
                    when={list()}
                    fallback={
                      <div class="grid grid-cols-[repeat(auto-fill,minmax(216px,1fr))] gap-3">
                        <For each={pagedFiles.shown()}>
                          {(file) => (
                            <QuewdFileCard
                              file={file}
                              siblings={sortedFiles()}
                            />
                          )}
                        </For>
                      </div>
                    }
                  >
                    <ImportedColumns />
                    <For each={pagedFiles.shown()}>
                      {(file) => (
                        <QuewdFileRow file={file} siblings={sortedFiles()} />
                      )}
                    </For>
                  </Show>
                  <PagedFooter section={n().name} paged={pagedFiles} />
                </section>
              </Show>
            </>
          )}
        </Show>
      </Show>
    </div>
  );
}
