import { EntityDetailBreadcrumbSkeleton } from '@app/components/entity-detail/EntityDetailBreadcrumbSkeleton';
import { ViewBreadcrumbs, ViewShell } from '@app/components/view-shell';
import { SplitHeaderScope } from '@components/app/SplitHeaderScope';
import { SidePanel } from '@components/app/side-panel';
import type { ParentProps } from 'solid-js';

/**
 * A task in desktop Tasks: its location, then the task's icon row (⋯, share,
 * linked items, side panel), which the task draws into this bar.
 */
export function TaskDetailPane(props: ParentProps<{ documentId: string }>) {
  return (
    // The task keeps this bar, so it never draws into an enclosing host's.
    <SplitHeaderScope.Root when={false}>
      <div class="flex size-full min-h-0 min-w-0 flex-col overflow-hidden">
        <ViewShell.TopBar>
          <ViewShell.TopBarTitle>
            <ViewBreadcrumbs.Outlet
              aria-label="Task location"
              fallback={<EntityDetailBreadcrumbSkeleton />}
            />
          </ViewShell.TopBarTitle>
          <ViewShell.TopBarActions>
            <SidePanel.HeaderActionsOutlet />
          </ViewShell.TopBarActions>
        </ViewShell.TopBar>
        <div class="relative min-h-0 min-w-0 flex-1">{props.children}</div>
      </div>
    </SplitHeaderScope.Root>
  );
}
