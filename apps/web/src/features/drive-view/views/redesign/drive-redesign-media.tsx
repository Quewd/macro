import {
  createPaged,
  ImportedLoadNote,
  PagedFooter,
  QuewdMediaTile,
} from '@app/features/quewd-data/imported-files';
import { groupQuewdMedia } from '@app/features/quewd-data/imported-media';
import { type QuewdFile, toFile } from '@app/features/quewd-data/model';
import { useQuewdItems } from '@app/features/quewd-data/queries';
import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { type EntityData, EntityRowIcon } from '@entity';
import TransitionIcon from '@icon/system/regular/arrows-left-right.svg';
import StackIcon from '@icon/system/regular/stack.svg';
import SwatchesIcon from '@icon/system/regular/swatches.svg';
import { Button, cn } from '@ui';
import { children, createMemo, For, type JSX, Show } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { AlbumGlyph, albumBadge } from '../../components/redesign/album-glyph';
import { DriveCategoryCards } from '../../components/redesign/drive-category-cards';
import { DriveContentSkeleton } from '../../components/redesign/drive-empty-state';
import { driveKindExtensionBadge } from '../../components/redesign/kind-label';
import { useDriveView } from '../../context/drive-context';
import type { DriveListItem } from '../../context/drive-source';
import { driveItemKind } from '../../core/drive-items';
import {
  type DriveMediaAlbum,
  driveMediaAlbum,
} from '../../core/drive-media-albums';
import { ALBUM_FACET } from '../../core/drive-type-album';
import { DriveThumbnail } from '../../thumbnails/drive-thumbnail';
import type { DriveCategoryCard } from '../shared/use-drive-category-cards';

/** One media item as an open-on-click tile: the entity's kind glyph and
 * extension badge over its name. A browse surface, not the full grid card —
 * no selection, drag, or row actions. */
function MediaTile(props: {
  row: DriveListItem;
  album: DriveMediaAlbum;
  class?: string;
  onOpen: (entity: EntityData, event?: MouseEvent) => void;
}) {
  const kind = () => driveItemKind(props.row.entity);
  const fileType = () =>
    'fileType' in props.row.entity ? props.row.entity.fileType : undefined;
  const name = () =>
    'name' in props.row.entity ? props.row.entity.name : undefined;
  return (
    <button
      type="button"
      onClick={(event) => props.onOpen(props.row.entity, event)}
      class={cn(
        'group/tile flex min-w-0 flex-col overflow-hidden rounded-xl text-left',
        'transition-colors not-touch:hover:bg-hover',
        'focus-visible:outline-2 focus-visible:outline-accent',
        props.class
      )}
    >
      <div class="relative flex h-24 w-full items-center justify-center overflow-hidden rounded-t-xl border-b border-edge-muted/60 bg-ink/[0.03]">
        <DriveThumbnail
          entity={props.row.entity}
          fallback={
            <div class="flex size-12 flex-col items-center justify-center rounded-xl border border-edge-muted/80 bg-surface/90 shadow-xs transition-transform duration-150 group-hover/tile:scale-105">
              <span class="size-6">
                <AlbumGlyph
                  album={props.album}
                  kindIcon={<EntityRowIcon entity={props.row.entity} />}
                />
              </span>
            </div>
          }
        />
        <span class="absolute right-2 bottom-1.5 rounded-md border border-edge-muted/80 bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted">
          {albumBadge(
            props.album,
            fileType(),
            driveKindExtensionBadge(kind(), fileType())
          )}
        </span>
      </div>
      <span class="min-w-0 truncate px-2 py-1.5 text-xs font-medium text-ink">
        {name()}
      </span>
    </button>
  );
}

/** Tiles drawn collapsed: two rows at the widest layout (6 columns). */
const COLLAPSED_TILES = 12;
/** Visible per layout when collapsed: 3 columns x 2, sm 4 x 2, lg 6 x 2. */
const collapsedClass = (index: number) =>
  index < 6 ? undefined : index < 8 ? 'hidden sm:flex' : 'hidden lg:flex';

/** A labeled media album: the type's name, its true count, and its tiles —
 * owned files first, then imported ones. The landing shows two rows and a link
 * to the type's full view; the full view (`full`) pages the whole album. */
export function MediaAlbum(props: {
  album: DriveMediaAlbum;
  label: string;
  rows: DriveListItem[];
  files: QuewdFile[];
  /** Imported files are still loading or failed to load: the count is a floor. */
  imported: { ready: boolean; error: boolean; retry: () => void };
  /** More owned files exist than are loaded, so the count is a floor. */
  moreOwned: boolean;
  full?: boolean;
  onSeeAll?: () => void;
  onOpen: (entity: EntityData, event?: MouseEvent) => void;
}) {
  const total = () => props.rows.length + props.files.length;
  // Pages the imported files directly: no per-file wrapper objects.
  const paged = createPaged(
    () => props.files,
    () => props.album
  );
  const rowTiles = () =>
    props.full ? props.rows : props.rows.slice(0, COLLAPSED_TILES);
  const fileTiles = () =>
    props.full
      ? paged.shown()
      : props.files.slice(0, Math.max(0, COLLAPSED_TILES - rowTiles().length));
  const exact = () => !props.moreOwned && props.imported.ready;
  const count = () => `${total()}${exact() ? '' : '+'}`;
  return (
    <section aria-label={props.label}>
      <header class="flex items-baseline gap-2 px-4 pt-4">
        <h2 class="text-sm font-semibold text-ink">{props.label}</h2>
        <Show when={total() > 0}>
          <span class="text-xs tabular-nums text-ink-subtle">{count()}</span>
        </Show>
      </header>
      <Show
        when={total() > 0}
        fallback={
          <Show
            when={props.imported.ready}
            fallback={<ImportedLoadNote {...props.imported} />}
          >
            <p class="px-4 pt-1 text-xs text-ink-muted">
              {t('drive.sideViewEmpty')}
            </p>
          </Show>
        }
      >
        <div class="grid grid-cols-3 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-6">
          <For each={rowTiles()}>
            {(row, index) => (
              <MediaTile
                row={row}
                album={props.album}
                class={props.full ? undefined : collapsedClass(index())}
                onOpen={props.onOpen}
              />
            )}
          </For>
          <For each={fileTiles()}>
            {(file, index) => (
              <QuewdMediaTile
                file={file}
                album={props.album}
                class={
                  props.full
                    ? undefined
                    : collapsedClass(rowTiles().length + index())
                }
              />
            )}
          </For>
        </div>
        <ImportedLoadNote {...props.imported} />
        <Show
          when={props.full}
          fallback={
            <Show when={total() > 6 || !exact()}>
              <div class="flex justify-center pb-2">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={t('drive.loadMoreInSection', {
                    section: props.label,
                  })}
                  onClick={() => props.onSeeAll?.()}
                >
                  {t('drive.loadMore')}
                </Button>
              </div>
            </Show>
          }
        >
          <PagedFooter section={props.label} paged={paged} />
        </Show>
      </Show>
    </section>
  );
}

/** How many owned rows still count as "a few": the list shrinks to them. */
const FEW_OWNED_ROWS = 6;

const IMPORTED_LABELS: Record<DriveMediaAlbum, () => string> = {
  images: () => t('drive.importedImages'),
  videos: () => t('drive.importedVideos'),
  audio: () => t('drive.importedAudio'),
  text: () => t('drive.importedText'),
};

const ALBUMS: Array<{ album: DriveMediaAlbum; label: () => string }> = [
  { album: 'images', label: () => t('drive.sidebarImages') },
  { album: 'videos', label: () => t('drive.sidebarVideos') },
  { album: 'audio', label: () => t('drive.sidebarAudio') },
  { album: 'text', label: () => t('drive.sidebarText') },
];

/** Owned rows and imported files of every album, with the imported list's load state. */
function useAlbumData() {
  const { source } = useDriveView();
  const importedFiles = useQuewdItems('file');
  // Classified once per load, not per render.
  const imported = createMemo(() =>
    groupQuewdMedia(unwrap(importedFiles.items()).map(toFile))
  );
  return {
    source,
    rows: (album: DriveMediaAlbum) =>
      source.items().filter((row) => driveMediaAlbum(row.entity) === album),
    files: (album: DriveMediaAlbum) => imported()[album],
    status: () => ({
      ready: importedFiles.ready(),
      error: importedFiles.error(),
      retry: importedFiles.retry,
    }),
  };
}

/**
 * The imported files of one type, as their own section under the normal My
 * files list or grid. Only mounted for the bare Type filter (`driveTypeAlbum`).
 */
function ImportedTypeSection(props: {
  album: DriveMediaAlbum;
  /** No owned files of this type: the section takes the whole pane. */
  fill: boolean;
  /** The list above is hidden: on phones clear the floating header bar. */
  clearHeader: boolean;
  files: QuewdFile[];
  status: { ready: boolean; error: boolean; retry: () => void };
}) {
  return (
    <div
      class={cn(
        props.clearHeader && 'max-md:pt-(--mobile-content-inset-top)',
        props.fill
          ? 'min-h-0 flex-1 overflow-y-auto max-md:pb-[calc(var(--safe-bottom,0px)+5rem)]'
          : 'max-h-[45%] shrink-0 overflow-y-auto border-t border-edge max-md:pb-[calc(var(--safe-bottom,0px)+5rem)]'
      )}
      data-quewd-imported-section={props.album}
    >
      <MediaAlbum
        full
        album={props.album}
        label={IMPORTED_LABELS[props.album]()}
        rows={[]}
        files={props.files}
        imported={props.status}
        moreOwned={false}
        onOpen={() => undefined}
      />
    </div>
  );
}

function ImportedTypeFrame(props: {
  album: DriveMediaAlbum;
  children: JSX.Element;
}) {
  const data = useAlbumData();
  const resolved = children(() => props.children);
  const files = () => data.files(props.album);
  const { source } = useDriveView();
  // Nothing owned of this type (a library that is nearly all imported): hide
  // the empty list rather than show it above the imported files. It stays
  // mounted, so it comes back as it was if an owned file appears.
  const ownedCount = () => (source.isLoading() ? -1 : source.items().length);
  const ownedEmpty = () => ownedCount() === 0 && files().length > 0;
  // A few owned rows: the list shrinks to them and the imported files get the
  // rest of the pane.
  const ownedFew = () =>
    ownedCount() > 0 && ownedCount() <= FEW_OWNED_ROWS && files().length > 0;
  // One fixed layout, so the list is never moved or remounted when the
  // imported list finishes loading: the list keeps `flex-1`, and the loading
  // note, a failure with its retry, or the section sits after it.
  return (
    <div class="flex size-full min-h-0 flex-col">
      {/* A flex column, so the mobile views, which rely on being direct
          children of one, fill it and scroll inside it instead of spilling. */}
      <div
        class={
          ownedEmpty()
            ? 'hidden'
            : cn(
                'flex min-h-0 flex-col overflow-hidden',
                ownedFew() ? 'flex-[0_1_auto]' : 'flex-1'
              )
        }
      >
        {resolved()}
      </div>
      <Show
        when={files().length > 0}
        fallback={<ImportedLoadNote {...data.status()} />}
      >
        <ImportedTypeSection
          album={props.album}
          fill={ownedEmpty() || ownedFew()}
          clearHeader={ownedEmpty()}
          files={files()}
          status={data.status()}
        />
      </Show>
    </div>
  );
}

/**
 * Keeps the normal My files list or grid exactly as it is and, for a bare
 * Type filter with imported files of that type, adds them as a section after
 * it. Without that filter, or with no imported files of the type, it renders
 * only the children.
 */
export function TypeAlbumFrame(props: {
  album: DriveMediaAlbum | undefined;
  children: JSX.Element;
}) {
  const resolved = children(() => props.children);
  return (
    <Show when={props.album} fallback={resolved()}>
      {(album) => (
        <ImportedTypeFrame album={album()}>{resolved()}</ImportedTypeFrame>
      )}
    </Show>
  );
}

/**
 * The Media landing: the owned media sorted into labeled albums — Images and
 * Videos, Audio and Text, each listing its real files as open-on-click tiles — and an Effects
 * group whose LUTs/Overlays/Transitions tiles deep-link to their library side
 * views. The owned-media query is set when the Media row opens (owned files,
 * Type = image/video); this view reads that live list and splits it by
 * `driveMediaAlbum`.
 */
export function DriveRedesignMedia() {
  const { state, actions } = useDriveView();
  const data = useAlbumData();

  const loadingEmpty = () =>
    data.source.isLoading() && data.source.items().length === 0;

  /** Opens a type's full view, the same one its sidebar row opens. */
  const openAlbum = (album: DriveMediaAlbum) => {
    setAssetsSideView(undefined);
    state.selectTab('owned');
    state.setFacetValues('type', [ALBUM_FACET[album]]);
  };

  const effectsCards = createMemo<DriveCategoryCard[]>(() => [
    {
      id: 'luts',
      label: t('drive.sidebarLuts'),
      icon: SwatchesIcon,
      onOpen: () => setAssetsSideView('luts'),
    },
    {
      id: 'overlays',
      label: t('drive.sidebarOverlays'),
      icon: StackIcon,
      onOpen: () => setAssetsSideView('overlays'),
    },
    {
      id: 'transitions',
      label: t('drive.sidebarTransitions'),
      icon: TransitionIcon,
      onOpen: () => setAssetsSideView('transitions'),
    },
  ]);

  return (
    <div
      class="size-full overflow-y-auto touch:pt-(--mobile-content-inset-top) touch:pb-[calc(var(--safe-bottom,0px)+5rem)]"
      data-assets-media-view=""
    >
      <Show
        when={!loadingEmpty()}
        fallback={<DriveContentSkeleton mode="grid" />}
      >
        <For each={ALBUMS}>
          {(entry) => (
            <MediaAlbum
              album={entry.album}
              label={entry.label()}
              rows={data.rows(entry.album)}
              files={data.files(entry.album)}
              imported={data.status()}
              moreOwned={data.source.hasMore()}
              onSeeAll={() => openAlbum(entry.album)}
              onOpen={actions.openEntity}
            />
          )}
        </For>
        <section aria-labelledby="assets-effects-heading">
          <h2
            id="assets-effects-heading"
            class="px-4 pt-4 text-sm font-semibold text-ink"
          >
            {t('drive.sidebarEffects')}
          </h2>
          <DriveCategoryCards cards={effectsCards()} />
        </section>
      </Show>
    </div>
  );
}
