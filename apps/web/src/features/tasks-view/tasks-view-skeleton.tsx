import { ViewSkeleton } from '@app/components/view-shell/ViewSkeleton';
import { t } from '@app/lib/i18n';

/** Tasks while its code loads: the task lists and the searchable list. */
export function TasksViewSkeleton() {
  return (
    <ViewSkeleton.Root asidePreferenceKey="tasks">
      <ViewSkeleton.Sidebar
        title={t('nav.tasks')}
        createLabel={t('tasks.newQuew')}
      />
      <ViewSkeleton.Main
        title="My tasks"
        controls={[1, 3, 2, '+ New ⌄', 1]}
        searchPlaceholder="Search tasks"
      />
    </ViewSkeleton.Root>
  );
}
