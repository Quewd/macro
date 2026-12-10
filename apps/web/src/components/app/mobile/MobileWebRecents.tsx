import { selectRecentAgentConversations } from '@app/features/agents-view/core/recent-conversations';
import { agentConversationsSoupInput } from '@app/features/agents-view/queries/agent-conversations-query';
import { qThreadId } from '@app/features/q-assistant/primitives/q-thread';
import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useUserId } from '@core/context/user';
import { useSoupItemsQuery } from '@queries/soup/items';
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
  const recents = createMemo(() =>
    selectRecentAgentConversations(
      // A pending query's data read would suspend the menu.
      query.isPending ? [] : (query.data?.entities ?? []),
      userId(),
      ''
    )
      // Q's thread has its own row above.
      .filter((conversation) => conversation.id !== qThreadId(userId()))
      .slice(0, RECENTS_LIMIT)
  );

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
              <span class="min-w-0 flex-1 truncate">
                {conversation.name ||
                  (conversation.type === 'agent_session'
                    ? t('agentWork.untitledConversation')
                    : t('agentWork.untitledChat'))}
              </span>
            </button>
          )}
        </For>
      </section>
    </Show>
  );
}
