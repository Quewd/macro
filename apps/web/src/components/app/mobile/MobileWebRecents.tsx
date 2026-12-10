import { createListController } from '@app/components/list';
import { conversationState } from '@app/features/agents-view/core/conversation-state';
import {
  type AgentConversationEntity,
  conversationTimestamp,
  selectRecentAgentConversations,
} from '@app/features/agents-view/core/recent-conversations';
import { agentConversationsSoupInput } from '@app/features/agents-view/queries/agent-conversations-query';
import { ConversationContextMenu } from '@app/features/agents-view/views/shared/conversation-context-menu/conversation-context-menu';
import { WaitingClock } from '@app/features/home/components/WaitingClock';
import { unreadFirst, waitingSince } from '@app/features/home/core/waiting';
import { toEntityActionListState } from '@app/features/next-soup/actions';
import { qThreadId } from '@app/features/q-assistant/primitives/q-thread';
import { MaybeSoupEntityActionDrawerManager } from '@app/features/soup';
import { withEntityNotifications } from '@app/features/soup/entity-notifications';
import { t } from '@app/lib/i18n';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useUserId } from '@core/context/user';
import { unreadFilterFn } from '@entity/utils/filter';
import { useSoupItemsQuery } from '@queries/soup/items';
import { cn } from '@ui';
import { createMemo, For, Show } from 'solid-js';
import { MobileWebMenuPanel } from './mobile-web-menu-panel';

/** How many conversations the phone menu lists, as ChatGPT's Recents does. */
const RECENTS_LIMIT = 20;

/**
 * The phone website menu's Recents: the person's chats and agent sessions,
 * newest first (ChatGPT's and Claude's phone sidebars). Picking one opens it;
 * a long press opens its menu (Rename, Delete, ...), as on their phone sites.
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
  // When each conversation started waiting for the person, or undefined
  // when nothing new happened since they last opened it. Same unread test as
  // Home's rows (its notifications, or a session that needs an answer).
  const waitingFrom = (conversation: AgentConversationEntity) => {
    const withNotifications = withEntityNotifications(
      conversation,
      notificationSource
    );
    const needsAnswer =
      conversation.type === 'agent_session' &&
      conversationState(conversation.status, conversation.turnState) ===
        'waiting';
    if (!unreadFilterFn(withNotifications) && !needsAnswer) return undefined;
    return waitingSince(
      withNotifications.notifications?.(),
      conversationTimestamp(conversation)
    );
  };
  const recents = createMemo(() => {
    const conversations = selectRecentAgentConversations(
      // A pending query's data read would suspend the menu.
      query.isPending ? [] : (query.data?.entities ?? []),
      userId(),
      ''
    )
      // Q's thread has its own row above.
      .filter((conversation) => conversation.id !== qThreadId(userId()))
      .map((conversation) => ({
        conversation,
        since: waitingFrom(conversation),
      }));
    // Unread rows jump to the top, newest first, as on a phone's messages.
    return unreadFirst(
      conversations,
      (row) => row.since !== undefined,
      (row) => conversationTimestamp(row.conversation)
    ).slice(0, RECENTS_LIMIT);
  });
  const recentConversations = createMemo(() =>
    recents().map((row) => row.conversation)
  );
  const open = (conversation: AgentConversationEntity) => {
    props.onPick();
    layout.openWithSplit(
      {
        type: conversation.type === 'agent_session' ? 'agent' : 'chat',
        id: conversation.id,
      },
      { referredFrom: 'sidebar' }
    );
  };
  // The row menu acts on a list; the menu's own list is the Recents rows.
  const list = createListController<AgentConversationEntity>({
    items: recentConversations,
    getKey: (conversation) => conversation.id,
    isSelectable: () => false,
    onActivate: ({ item }) => open(item),
  });
  const actionList = toEntityActionListState({
    controller: list,
    getEntity: (conversation) => conversation,
  });

  return (
    <Show when={recents().length > 0}>
      <section
        aria-label={t('nav.recents')}
        data-mobile-web-recents=""
        class="flex flex-col px-3 pt-5"
      >
        <h2 class="px-3 pb-1 text-[16px] font-medium text-ink-extra-muted">
          {t('nav.recents')}
        </h2>
        {/* A phone opens a row's actions as a sheet; the manager hosts it. */}
        <MobileWebMenuPanel>
          <MaybeSoupEntityActionDrawerManager>
            <For each={recents()}>
              {({ conversation, since }) => (
                <ConversationContextMenu
                  conversation={conversation}
                  focusKey={conversation.id}
                  list={actionList}
                >
                  <button
                    type="button"
                    data-press-surface=""
                    data-mobile-web-recent=""
                    class="flex h-11 w-full shrink-0 items-center rounded-[10px] px-3 text-left text-[16px] text-ink-muted outline-none focus-visible:ring-2 focus-visible:ring-ink/50"
                    onClick={() => open(conversation)}
                  >
                    <span
                      class={cn(
                        'min-w-0 flex-1 truncate',
                        since !== undefined && 'text-accent'
                      )}
                    >
                      {conversation.name ||
                        (conversation.type === 'agent_session'
                          ? t('agentWork.untitledConversation')
                          : t('agentWork.untitledChat'))}
                    </span>
                    <Show when={since}>
                      {(from) => <WaitingClock since={from()} class="ml-2" />}
                    </Show>
                  </button>
                </ConversationContextMenu>
              )}
            </For>
          </MaybeSoupEntityActionDrawerManager>
        </MobileWebMenuPanel>
      </section>
    </Show>
  );
}
