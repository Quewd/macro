import {
  createPaged,
  ImportedLoadNote,
  QuewdMediaTile,
} from '@app/features/quewd-data/imported-files';
import { groupQuewdMedia } from '@app/features/quewd-data/imported-media';
import { type QuewdFile, toFile } from '@app/features/quewd-data/model';
import { useQuewdItems } from '@app/features/quewd-data/queries';
import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { type EntityData, EntityRowIcon } from '@entity';
import TransitionIcon from '@icon/system/regular/arrows-left-right.svg';
import StackIcon from '@icon/system/regular/stack.svg';
import SwatchesIcon from '@icon/system/regular/swatches.svg';
import { Button, cn } from '@ui';
import { createMemo, For, Show } from 'solid-js';
import { AlbumGlyph, albumBadge } from '../../components/redesign/album-glyph';
import { DriveCategoryCards } from '../../components/redesign/drive-category-cards';
import { DriveContentSkeleton } from '../../components/redesign/drive-empty-state';
import { DriveSectionLoadMore } from '../../components/redesign/drive-section-load-more';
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

type AlbumTile = { row: DriveListItem } | { file: QuewdFile };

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
  /** Reads the next page of owned files. */
  loadMoreOwned?: () => void;
  onSeeAll?: () => void;
  onOpen: (entity: EntityData, event?: MouseEvent) => void;
}) {
  const all = createMemo<AlbumTile[]>(() => [
    ...props.rows.map((row) => ({ row })),
    ...props.files.map((file) => ({ file })),
  ]);
  const paged = createPaged(all);
  const tiles = () =>
    props.full ? paged.shown() : all().slice(0, COLLAPSED_TILES);
  const exact = () => !props.moreOwned && props.imported.ready;
  const count = () => `${all().length}${exact() ? '' : '+'}`;
  return (
    <section aria-label={props.label}>
      <header class="flex items-baseline gap-2 px-4 pt-4">
        <h2 class="text-sm font-semibold text-ink">{props.label}</h2>
        <Show when={all().length > 0}>
          <span class="text-xs tabular-nums text-ink-subtle">{count()}</span>
        </Show>
      </header>
      <Show
        when={all().length > 0}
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
          <For each={tiles()}>
            {(tile, index) => {
              const cls = () =>
                props.full ? undefined : collapsedClass(index());
              return 'row' in tile ? (
                <MediaTile
                  row={tile.row}
                  album={props.album}
                  class={cls()}
                  onOpen={props.onOpen}
                />
              ) : (
                <QuewdMediaTile
                  file={tile.file}
                  album={props.album}
                  class={cls()}
                />
              );
            }}
          </For>
        </div>
        <ImportedLoadNote {...props.imported} />
        <Show
          when={props.full}
          fallback={
            <Show when={all().length > 6 || !exact()}>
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
          <Show when={paged.hasMore() || props.moreOwned} fallback={null}>
            <DriveSectionLoadMore
              section={props.label}
              hasMore={true}
              loading={false}
              failed={false}
              onLoadMore={() =>
                paged.hasMore() ? paged.more() : props.loadMoreOwned?.()
              }
            />
          </Show>
        </Show>
      </Show>
    </section>
  );
}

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
    groupQuewdMedia(importedFiles.items().map(toFile))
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
 * One type's full view (a sidebar row such as Images): the owned files of that
 * type and the imported ones, together and paged. Shown only for the bare Type
 * filter (see `driveTypeAlbum`).
 */
export function DriveRedesignTypeAlbum(props: { album: DriveMediaAlbum }) {
  const { actions } = useDriveView();
  const data = useAlbumData();
  const entry = () => ALBUMS.find((a) => a.album === props.album);
  const loadingEmpty = () =>
    data.source.isLoading() && data.source.items().length === 0;
  return (
    <div class="size-full overflow-y-auto" data-assets-type-album={props.album}>
      <Show
        when={!loadingEmpty()}
        fallback={<DriveContentSkeleton mode="grid" />}
      >
        <MediaAlbum
          full
          album={props.album}
          label={entry()?.label() ?? ''}
          rows={data.rows(props.album)}
          files={data.files(props.album)}
          imported={data.status()}
          moreOwned={data.source.hasMore()}
          loadMoreOwned={() =>
            fireAndForget(data.source.loadMore(), 'drive-type-album')
          }
          onOpen={actions.openEntity}
        />
      </Show>
    </div>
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
    <div class="size-full overflow-y-auto" data-assets-media-view="">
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
