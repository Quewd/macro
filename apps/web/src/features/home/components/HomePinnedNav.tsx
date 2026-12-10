import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import {
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';

/**
 * Home's fixed row above its sessions, as in Claude or Codex: the Quew agent,
 * on the same rhythm as New above it and the rows below. Quew itself is the
 * rail icon.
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
      // Same 4px rhythm as New above it and the rows below.
      class="mx-(--sidebar-gutter) my-(--sidebar-row-gap)"
    >
      <ViewSidebar.Nav aria-label={t('nav.home')}>
        <ViewSidebar.Item
          data-home-pinned-item="agent"
          active={props.agentActive}
          onClick={() => props.onOpenAgent()}
        >
          {/* The assistant: its swirl, then the white quewd wordmark. */}
          <QuewdSwirlIcon
            data-sidebar-row-icon=""
            class="size-4 shrink-0 text-accent"
          />
          <QuewdWordmark class="text-[15px]" />
        </ViewSidebar.Item>
      </ViewSidebar.Nav>
    </div>
  );
}
