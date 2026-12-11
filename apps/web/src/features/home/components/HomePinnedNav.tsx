import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import {
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';

/**
 * Home's fixed rows under New, as ChatGPT keeps Codex there: Q., the person's
 * assistant, then quewd, their tasks. Each is its white wordmark; quewd carries
 * the swirl, and Q.'s icon place stays empty so the words line up.
 */
export function HomePinnedNav(props: {
  /** Opens Q.'s thread beside the list. */
  onOpenAgent: () => void;
  /** Q.'s thread is the one shown. */
  agentActive: boolean;
  /** Opens the task list. */
  onOpenTasks: () => void;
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
          <span
            data-sidebar-row-icon=""
            aria-hidden="true"
            class="size-4 shrink-0"
          />
          <QuewdWordmark word="Q" class="text-[15px]" />
        </ViewSidebar.Item>
        <ViewSidebar.Item
          data-home-pinned-item="tasks"
          onClick={() => props.onOpenTasks()}
        >
          <QuewdSwirlIcon
            data-sidebar-row-icon=""
            class="size-4 shrink-0 text-accent"
          />
          <QuewdWordmark word="quewd" class="text-[15px]" />
        </ViewSidebar.Item>
      </ViewSidebar.Nav>
    </div>
  );
}
