import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { QuewdSwirlIcon } from '@components/app/sidebar-next/quewd-icons';

/**
 * Home's fixed row above its sessions, as in Claude or Codex: the Quew agent,
 * then a dashed line. Quew itself is the rail icon.
 */
export function HomePinnedNav(props: {
  /** Opens the agent's new-session screen beside the list. */
  onOpenAgent: () => void;
  /** The agent's new-session screen is the one shown. */
  agentActive: boolean;
}) {
  return (
    <div
      data-home-pinned
      class="mx-(--sidebar-gutter) my-(--sidebar-row-gap) flex flex-col gap-(--sidebar-row-gap)"
    >
      <ViewSidebar.Nav aria-label={t('nav.home')}>
        <ViewSidebar.Item
          data-home-pinned-item="agent"
          active={props.agentActive}
          onClick={() => props.onOpenAgent()}
        >
          {/* Q with its swirl, as ChatGPT's top rows carry an icon. */}
          <QuewdSwirlIcon
            data-sidebar-row-icon=""
            class="size-4 shrink-0 text-accent"
          />
          <span class="truncate text-ink">{t('nav.quewAgent')}</span>
        </ViewSidebar.Item>
      </ViewSidebar.Nav>
      <div
        aria-hidden="true"
        class="mx-2 my-1 border-t border-dashed border-edge-frame"
      />
    </div>
  );
}
