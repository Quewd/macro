import { setAssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import TransitionIcon from '@icon/system/regular/arrows-left-right.svg';
import ImagesIcon from '@icon/system/regular/images.svg';
import StackIcon from '@icon/system/regular/stack.svg';
import SwatchesIcon from '@icon/system/regular/swatches.svg';
import VideoIcon from '@icon/system/regular/video-camera.svg';
import WaveformIcon from '@icon/system/regular/waveform.svg';
import { createMemo } from 'solid-js';
import { DriveCategoryCards } from '../../components/redesign/drive-category-cards';
import { useDriveView } from '../../context/drive-context';
import { useDriveFilters } from '../../filters/use-drive-filters';
import type { DriveCategoryCard } from '../shared/use-drive-category-cards';

/**
 * The Media landing: the media file types as per-type entries (Images, Videos
 * open the real Type-filtered grid; Audio opens Sounds) and the Effects group
 * (LUTs/Overlays/Transitions) deep-linking to their library side views. Shown
 * when the Media Assets row is open. Inline per-type album thumbnails are a
 * later increment: the Drive grid can't yet render a supplied row list, and
 * there is no owned-media-by-type query to feed them.
 */
export function DriveRedesignMedia() {
  const { state } = useDriveView();
  const filters = useDriveFilters();

  const openType = (typeId: 'file-image' | 'file-video') => {
    setAssetsSideView(undefined);
    state.selectTab('owned');
    filters.setGroupSelection('type', [typeId]);
  };

  const mediaCards = createMemo<DriveCategoryCard[]>(() => [
    {
      id: 'images',
      label: t('drive.sidebarImages'),
      icon: ImagesIcon,
      onOpen: () => openType('file-image'),
    },
    {
      id: 'videos',
      label: t('drive.sidebarVideos'),
      icon: VideoIcon,
      onOpen: () => openType('file-video'),
    },
    {
      id: 'audio',
      label: t('drive.sidebarAudio'),
      icon: WaveformIcon,
      onOpen: () => setAssetsSideView('sounds'),
    },
  ]);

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
      <section aria-labelledby="assets-media-heading">
        <h2
          id="assets-media-heading"
          class="px-4 pt-4 text-sm font-semibold text-ink-muted"
        >
          {t('drive.sidebarMedia')}
        </h2>
        <DriveCategoryCards cards={mediaCards()} />
      </section>
      <section aria-labelledby="assets-effects-heading">
        <h2
          id="assets-effects-heading"
          class="px-4 pt-2 text-sm font-semibold text-ink-muted"
        >
          {t('drive.sidebarEffects')}
        </h2>
        <DriveCategoryCards cards={effectsCards()} />
      </section>
    </div>
  );
}
