import {
  conversationTimestamp,
  selectRecentAgentConversations,
} from '@app/features/agents-view/core/recent-conversations';
import { agentConversationsSoupInput } from '@app/features/agents-view/queries/agent-conversations-query';
import { WaitingClock } from '@app/features/home/components/WaitingClock';
import { unreadFirst, waitingSince } from '@app/features/home/core/waiting';
import { qThreadId } from '@app/features/q-assistant/primitives/q-thread';
import { t } from '@app/lib/i18n';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useUserId } from '@core/context/user';
import { notificationIsRead } from '@notifications/notification-helpers';
import type { UnifiedNotification } from '@notifications/types';
import { useSoupItemsQuery } from '@queries/soup/items';
import { cn } from '@ui';
import { createMemo, For, Show } from 'solid-js';

/** How many conversations the phone menu lists, as ChatGPT's Recents does. */
const RECENTS_LIMIT = 20;

/**
 * The phone website menu's Recents: the person's chats and agent sessions,
 * newest first (ChatGPT's and Claude's phone sidebars). Picking one opens it.
 */
export function MobileWebRecents(props: { onPick: () => void }) {
  const layout = useSplitLayout();
  const userId = useUserId();
  const query = useSoupItemsQuery(
    () =>
      agentConversationsSoupInput(userId() ?? '', {
        showUnlistedRuns: false,
        sort: 'updated',
      }),
    () => ({ enabled: Boolean(userId()), keepPreviousData: true })
  );
  const notificationSource = useGlobalNotificationSource();
  // Each conversation's unread notifications: something new since it was
  // last opened (usually Q or an agent finishing a reply).
  const unreadByEntity = createMemo(() => {
    const byEntity: Record<string, UnifiedNotification[]> = {};
    for (const notification of notificationSource.notifications()) {
      if (notificationIsRead(notification)) continue;
      const list = byEntity[notification.entity_id] ?? [];
      list.push(notification);
      byEntity[notification.entity_id] = list;
    }
    return byEntity;
  });
  const waitingFrom = (id: string) => {
    const unread = unreadByEntity()[id];
    return unread ? waitingSince(unread, undefined) : undefined;
  };
  const recents = createMemo(() => {
    const conversations = selectRecentAgentConversations(
      // A pending query's data read would suspend the menu.
      query.isPending ? [] : (query.data?.entities ?? []),
      userId(),
      ''
    )
      // Q's thread has its own row above.
      .filter((conversation) => conversation.id !== qThreadId(userId()));
    // Unread rows jump to the top, newest first, as on a phone's messages.
    return unreadFirst(
      conversations,
      (conversation) => Boolean(unreadByEntity()[conversation.id]),
      conversationTimestamp
    ).slice(0, RECENTS_LIMIT);
  });

  return (
    <Show when={recents().length > 0}>
      <section
        aria-label={t('nav.recents')}
        data-mobile-web-recents=""
        class="flex flex-col px-3 pt-5"
      >
        <h2 class="px-3 pb-1 text-[13px] font-medium text-ink-muted">
          {t('nav.recents')}
        </h2>
        <For each={recents()}>
          {(conversation) => (
            <button
              type="button"
              data-press-surface=""
              class="flex h-10 w-full shrink-0 items-center rounded-[10px] px-3 text-left text-[16px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ink/50"
              onClick={() => {
                props.onPick();
                layout.openWithSplit(
                  {
                    type:
                      conversation.type === 'agent_session' ? 'agent' : 'chat',
                    id: conversation.id,
                  },
                  { referredFrom: 'sidebar' }
                );
              }}
            >
              <span
                class={cn(
                  'min-w-0 flex-1 truncate',
                  waitingFrom(conversation.id) !== undefined && 'text-accent'
                )}
              >
                {conversation.name ||
                  (conversation.type === 'agent_session'
                    ? t('agentWork.untitledConversation')
                    : t('agentWork.untitledChat'))}
              </span>
              <Show when={waitingFrom(conversation.id)}>
                {(since) => <WaitingClock since={since()} class="ml-2" />}
              </Show>
            </button>
          )}
        </For>
      </section>
    </Show>
  );
}
