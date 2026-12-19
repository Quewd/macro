import { ViewSkeleton } from '@app/components/view-shell/ViewSkeleton';
import { t } from '@app/lib/i18n';

/** Drive while its code loads: the folders sidebar and the searchable file list. */
export function DriveViewSkeleton() {
  return (
    <ViewSkeleton.Root asidePreferenceKey="documents">
      <ViewSkeleton.Sidebar title="Assets" createLabel="New" />
      <ViewSkeleton.Main
        title="My Assets"
        controls={[1, 1, '+ New ⌄', 1]}
        searchPlaceholder={t('drive.searchDrivePlaceholder')}
      />
    </ViewSkeleton.Root>
  );
}
