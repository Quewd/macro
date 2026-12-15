import {
  createPaged,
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
import { createMemo, createSignal, For, Show } from 'solid-js';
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
 * owned files first, then imported ones. Two rows on the landing; "Load more"
 * opens the whole album, a page at a time. */
function MediaAlbum(props: {
  album: DriveMediaAlbum;
  label: string;
  rows: DriveListItem[];
  files: QuewdFile[];
  /** More owned files exist than are loaded, so the count is a floor. */
  moreOwned: boolean;
  onOpen: (entity: EntityData, event?: MouseEvent) => void;
}) {
  const [expanded, setExpanded] = createSignal(false);
  const all = createMemo<AlbumTile[]>(() => [
    ...props.rows.map((row) => ({ row })),
    ...props.files.map((file) => ({ file })),
  ]);
  const paged = createPaged(all);
  const tiles = () =>
    expanded() ? paged.shown() : all().slice(0, COLLAPSED_TILES);
  const count = () => `${all().length}${props.moreOwned ? '+' : ''}`;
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
          <p class="px-4 pt-1 text-xs text-ink-muted">
            {t('drive.sideViewEmpty')}
          </p>
        }
      >
        <div class="grid grid-cols-3 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-6">
          <For each={tiles()}>
            {(tile, index) => {
              const cls = () =>
                expanded() ? undefined : collapsedClass(index());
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
        <Show
          when={expanded()}
          fallback={
            <Show when={all().length > 6 || props.moreOwned}>
              <div class="flex justify-center pb-2">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={t('drive.loadMoreInSection', {
                    section: props.label,
                  })}
                  onClick={() => setExpanded(true)}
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

/**
 * The Media landing: the owned media sorted into labeled albums — Images and
 * Videos, Audio and Text, each listing its real files as open-on-click tiles — and an Effects
 * group whose LUTs/Overlays/Transitions tiles deep-link to their library side
 * views. The owned-media query is set when the Media row opens (owned files,
 * Type = image/video); this view reads that live list and splits it by
 * `driveMediaAlbum`.
 */
export function DriveRedesignMedia() {
  const { source, actions } = useDriveView();

  const albumRows = (album: DriveMediaAlbum) =>
    source.items().filter((row) => driveMediaAlbum(row.entity) === album);
  const images = createMemo(() => albumRows('images'));
  const videos = createMemo(() => albumRows('videos'));
  const audio = createMemo(() => albumRows('audio'));
  const text = createMemo(() => albumRows('text'));

  // Imported files join the same albums; classified once, not per render.
  const importedFiles = useQuewdItems('file');
  const imported = createMemo(() =>
    groupQuewdMedia(importedFiles.items().map(toFile))
  );

  const loadingEmpty = () => source.isLoading() && source.items().length === 0;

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
        <MediaAlbum
          album="images"
          moreOwned={source.hasMore()}
          label={t('drive.sidebarImages')}
          rows={images()}
          files={imported().images}
          onOpen={actions.openEntity}
        />
        <MediaAlbum
          album="videos"
          moreOwned={source.hasMore()}
          label={t('drive.sidebarVideos')}
          rows={videos()}
          files={imported().videos}
          onOpen={actions.openEntity}
        />
        <MediaAlbum
          album="audio"
          moreOwned={source.hasMore()}
          label={t('drive.sidebarAudio')}
          rows={audio()}
          files={imported().audio}
          onOpen={actions.openEntity}
        />
        <MediaAlbum
          album="text"
          moreOwned={source.hasMore()}
          label={t('drive.sidebarText')}
          rows={text()}
          files={imported().text}
          onOpen={actions.openEntity}
        />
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
