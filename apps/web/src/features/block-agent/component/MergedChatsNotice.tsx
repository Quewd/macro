import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { openInNewSplitForMention } from '@core/util/openInNewSplit';
import { useSplitNavigationHandler } from '@core/util/useSplitNavigationHandler';
import { undoAgentSessionMerges } from '@queries/agent-session/entity-mutations';
import { useSessionMergesQuery } from '@queries/agent-session/merges';
import type { SessionMergesResponse } from '@service-agent-harness/client';
import type {
  AgentSessionResponse,
  MergedSessionResponse,
} from '@service-agent-harness/generated/schemas';
import { Button } from '@ui';
import { type Accessor, createSignal, For, Show } from 'solid-js';

type MergeableSession = Pick<AgentSessionResponse, 'id' | 'ownerId'>;

/** The merges around a session, only for its owner: they name the owner's other chats. */
export function useSessionMerges(
  session: Accessor<MergeableSession | null | undefined>
): Accessor<SessionMergesResponse | undefined> {
  const userId = useUserId();
  const ownId = () => {
    const current = session();
    return current && current.ownerId === userId() ? current.id : undefined;
  };
  const query = useSessionMergesQuery(ownId);
  return () => (ownId() && query.isSuccess ? query.data : undefined);
}

export function MergedChatLink(props: { chat: MergedSessionResponse }) {
  const { openWithSplit } = useSplitLayout();
  const navigation = useSplitNavigationHandler<HTMLButtonElement>((event) =>
    openWithSplit(
      { type: 'agent', id: props.chat.sessionId },
      { preferNewSplit: openInNewSplitForMention(event.shiftKey, true) }
    )
  );
  return (
    <button
      type="button"
      class="max-w-full truncate align-bottom font-medium text-ink underline-offset-2 hover:underline"
      {...navigation}
    >
      {props.chat.name}
    </button>
  );
}

/** Names the past chats that were merged into this one, with one Undo for all of them. */
export function MergedChatsNotice(props: {
  session: MergeableSession | null | undefined;
}) {
  const merges = useSessionMerges(() => props.session);
  const [undoing, setUndoing] = createSignal(false);

  const undo = async () => {
    const id = props.session?.id;
    if (!id) return;
    setUndoing(true);
    try {
      await undoAgentSessionMerges(id);
    } catch {
      toast.failure(t('agentMerge.undoFailed'));
    } finally {
      setUndoing(false);
    }
  };

  return (
    <Show when={merges()?.mergedIn.length}>
      <div
        class="flex min-h-8 min-w-0 items-center justify-between gap-3 px-1 text-xs text-ink-muted"
        data-merged-chats
      >
        <div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span>{t('agentMerge.mergedIn')}</span>
          <For each={merges()?.mergedIn}>
            {(chat, index) => (
              <span class="flex min-w-0 max-w-full">
                <MergedChatLink chat={chat} />
                <Show when={index() < (merges()?.mergedIn.length ?? 0) - 1}>
                  ,
                </Show>
              </span>
            )}
          </For>
        </div>
        <Button variant="ghost" size="sm" disabled={undoing()} onClick={undo}>
          {undoing() ? t('agentMerge.undoing') : t('agentMerge.undo')}
        </Button>
      </div>
    </Show>
  );
}
