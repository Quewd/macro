import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import {
  IQOutlineIcon,
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';

/**
 * Home's fixed rows under New, as ChatGPT keeps Codex there: iQ, the person's
 * assistant, then quewd, their tasks. Each is its white wordmark after its
 * icon: iQ's no-fill helmet, quewd's swirl.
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
          <IQOutlineIcon
            data-sidebar-row-icon=""
            class="size-4 shrink-0 text-ink"
          />
          <QuewdWordmark
            word="iQ"
            class="text-[15px] font-semibold tracking-[-0.007em] text-ink/85"
          />
        </ViewSidebar.Item>
        <ViewSidebar.Item
          data-home-pinned-item="tasks"
          onClick={() => props.onOpenTasks()}
        >
          <QuewdSwirlIcon
            data-sidebar-row-icon=""
            class="size-4 shrink-0 text-accent"
          />
          <QuewdWordmark
            word="quewd"
            class="text-[15px] font-semibold tracking-[-0.007em] text-ink/85"
          />
        </ViewSidebar.Item>
      </ViewSidebar.Nav>
    </div>
  );
}
