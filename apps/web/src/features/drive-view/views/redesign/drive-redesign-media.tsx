import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { type EntityData, EntityRowIcon } from '@entity';
import TransitionIcon from '@icon/system/regular/arrows-left-right.svg';
import StackIcon from '@icon/system/regular/stack.svg';
import SwatchesIcon from '@icon/system/regular/swatches.svg';
import { cn } from '@ui';
import { createMemo, For, Show } from 'solid-js';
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
        'focus-visible:outline-2 focus-visible:outline-accent'
      )}
    >
      <div class="relative flex h-24 w-full items-center justify-center overflow-hidden rounded-t-xl border-b border-edge-muted/60 bg-ink/[0.03]">
        <DriveThumbnail
          entity={props.row.entity}
          fallback={
            <div class="flex size-12 flex-col items-center justify-center rounded-xl border border-edge-muted/80 bg-surface/90 shadow-xs transition-transform duration-150 group-hover/tile:scale-105">
              <span class="size-6">
                <EntityRowIcon entity={props.row.entity} />
              </span>
            </div>
          }
        />
        <span class="absolute right-2 bottom-1.5 rounded-md border border-edge-muted/80 bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted">
          {driveKindExtensionBadge(kind(), fileType())}
        </span>
      </div>
      <span class="min-w-0 truncate px-2 py-1.5 text-xs font-medium text-ink">
        {name()}
      </span>
    </button>
  );
}

/** A labeled media album: the type's name, its count, and its tiles. */
function MediaAlbum(props: {
  label: string;
  rows: DriveListItem[];
  onOpen: (entity: EntityData, event?: MouseEvent) => void;
}) {
  return (
    <section aria-label={props.label}>
      <header class="flex items-baseline gap-2 px-4 pt-4">
        <h2 class="text-sm font-semibold text-ink">{props.label}</h2>
        <Show when={props.rows.length > 0}>
          <span class="text-xs tabular-nums text-ink-subtle">
            {props.rows.length}
          </span>
        </Show>
      </header>
      <Show
        when={props.rows.length > 0}
        fallback={
          <p class="px-4 pt-1 text-xs text-ink-muted">
            {t('drive.sideViewEmpty')}
          </p>
        }
      >
        <div class="grid grid-cols-3 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-6">
          <For each={props.rows}>
            {(row) => <MediaTile row={row} onOpen={props.onOpen} />}
          </For>
        </div>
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
          label={t('drive.sidebarImages')}
          rows={images()}
          onOpen={actions.openEntity}
        />
        <MediaAlbum
          label={t('drive.sidebarVideos')}
          rows={videos()}
          onOpen={actions.openEntity}
        />
        <MediaAlbum
          label={t('drive.sidebarAudio')}
          rows={audio()}
          onOpen={actions.openEntity}
        />
        <MediaAlbum
          label={t('drive.sidebarText')}
          rows={text()}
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
