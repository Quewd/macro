import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { navigateToSidebarView } from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { getIconConfig } from '@core/component/EntityIcon';
import AgentIcon from '@icon/system/regular/sparkle.svg';
import { Dynamic } from 'solid-js/web';

/**
 * Home's fixed rows above its sessions, as in Claude or Codex: Quew (the task
 * list, always pinned), the Quew agent, then a dashed line.
 */
export function HomePinnedNav(props: {
  /** Opens the agent's new-session screen beside the list. */
  onOpenAgent: () => void;
  /** The agent's new-session screen is the one shown. */
  agentActive: boolean;
}) {
  const layout = useSplitLayout();
  return (
    <div
      data-home-pinned
      class="mx-(--sidebar-gutter) my-(--sidebar-row-gap) flex flex-col gap-(--sidebar-row-gap)"
    >
      <ViewSidebar.Nav aria-label={t('nav.home')}>
        <ViewSidebar.Item
          data-home-pinned-item="quew"
          onClick={(event) =>
            navigateToSidebarView({
              viewId: 'tasks',
              shiftKey: event.shiftKey,
              openWithSplit: layout.openWithSplit,
            })
          }
        >
          <ViewSidebar.Icon>
            <Dynamic component={getIconConfig('task').icon} class="size-4" />
          </ViewSidebar.Icon>
          <span class="truncate">{t('nav.tasks')}</span>
        </ViewSidebar.Item>
        <ViewSidebar.Item
          data-home-pinned-item="agent"
          active={props.agentActive}
          onClick={() => props.onOpenAgent()}
        >
          <ViewSidebar.Icon>
            <AgentIcon class="size-4" />
          </ViewSidebar.Icon>
          <span class="truncate">{t('nav.quewAgent')}</span>
        </ViewSidebar.Item>
      </ViewSidebar.Nav>
      <div
        aria-hidden="true"
        class="mx-2 my-1 border-t border-dashed border-edge-frame"
      />
    </div>
  );
}
