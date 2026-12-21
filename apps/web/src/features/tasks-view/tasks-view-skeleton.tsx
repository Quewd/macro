import { ViewSkeleton } from '@app/components/view-shell/ViewSkeleton';
import { t } from '@app/lib/i18n';

/** Tasks while its code loads: the task lists and the searchable list. */
export function TasksViewSkeleton() {
  return (
    <ViewSkeleton.Root asidePreferenceKey="tasks">
      <ViewSkeleton.Sidebar title={t('nav.tasks')} createLabel="New Quew" />
      <ViewSkeleton.Main
        title="My Quews"
        controls={[1, 3, 2, '+ New ⌄', 1]}
        searchPlaceholder="Search Quews"
      />
    </ViewSkeleton.Root>
  );
}
