import { conversationStart } from '@app/features/agents-view/core/conversation-start';
import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { openInNewSplitForMention } from '@core/util/openInNewSplit';
import { useSplitNavigationHandler } from '@core/util/useSplitNavigationHandler';
import {
  answerAgentSessionMerge,
  undoAgentSessionMerges,
} from '@queries/agent-session/entity-mutations';
import { useSessionMergesQuery } from '@queries/agent-session/merges';
import type { SessionMergesResponse } from '@service-agent-harness/client';
import type {
  AgentSessionResponse,
  MergeSuggestionResponse,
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

export function MergedChatLink(props: {
  chat: { sessionId: string; name: string };
}) {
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

/**
 * Asks whether a past chat that looks like the same work should be merged into
 * this one. The live region stays mounted so the question is announced when it
 * appears, and uses `sr-only` while empty so it takes no space.
 */
function MergeSuggestion(props: {
  sessionId: string | undefined;
  suggestion: MergeSuggestionResponse | null | undefined;
}) {
  const [answering, setAnswering] = createSignal<'yes' | 'no'>();

  const answer = async (
    suggestion: MergeSuggestionResponse,
    merge: boolean
  ) => {
    const id = props.sessionId;
    if (!id) return;
    setAnswering(merge ? 'yes' : 'no');
    try {
      const merged = await answerAgentSessionMerge(id, suggestion, merge);
      if (merge && !merged) toast.alert(t('agentMerge.notMerged'));
    } catch {
      toast.failure(t('agentMerge.answerFailed'));
    } finally {
      setAnswering(undefined);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      class={props.suggestion ? undefined : 'sr-only'}
    >
      <Show when={props.suggestion}>
        {(suggestion) => (
          <div
            class="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-edge-muted bg-surface px-3 py-2 text-sm text-ink"
            data-merge-suggestion
          >
            <p class="min-w-0 flex-1 basis-64">
              {t('agentMerge.suggestion')}{' '}
              <MergedChatLink chat={suggestion()} />{' '}
              <Show when={conversationStart(suggestion().createdAt)}>
                {(start) => (
                  <span class="text-ink-muted">({start().date})</span>
                )}
              </Show>
              . {t('agentMerge.mergeThem')}
            </p>
            <div class="flex shrink-0 items-center gap-1.5">
              <Button
                variant="primary"
                size="sm"
                disabled={answering() !== undefined}
                onClick={() => answer(suggestion(), true)}
              >
                {answering() === 'yes'
                  ? t('agentMerge.merging')
                  : t('agentMerge.yes')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={answering() !== undefined}
                onClick={() => answer(suggestion(), false)}
              >
                {t('agentMerge.no')}
              </Button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}

/**
 * Above the composer: the past chats that were merged into this one, with one
 * Undo for all of them, and the past chat the person is asked about.
 */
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
    <>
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
      <MergeSuggestion
        sessionId={props.session?.id}
        suggestion={merges()?.suggestion}
      />
    </>
  );
}
