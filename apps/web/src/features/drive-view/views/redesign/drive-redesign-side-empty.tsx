import type { AssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { EmptyStatePanel } from '@ui';
import { match } from 'ts-pattern';

type EmptySideView = Exclude<AssetsSideView, 'sounds'>;

const titleFor = (view: EmptySideView) =>
  match(view)
    .with('recordings', () => t('drive.sidebarRecordings'))
    .with('luts', () => t('drive.sidebarLuts'))
    .with('overlays', () => t('drive.sidebarOverlays'))
    .with('transitions', () => t('drive.sidebarTransitions'))
    .with('studio', () => t('drive.sidebarStudio'))
    .exhaustive();

/** An Assets row with no backing data yet: says so, shows nothing made up. */
export function DriveRedesignSideEmpty(props: { view: EmptySideView }) {
  return (
    <div class="size-full" data-assets-empty-view={props.view}>
      <EmptyStatePanel
        centered
        title={titleFor(props.view)}
        description={t('drive.sideViewEmpty')}
      />
    </div>
  );
}
