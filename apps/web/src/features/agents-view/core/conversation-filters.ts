import { useSessionActivity } from '@core/agent-session/session-activity';
import { notificationIsRead } from '@entity/utils/notification';
import { isSessionArchived } from '@service-agent-harness/session-archive';
import { match } from 'ts-pattern';
import {
  type ConversationState,
  conversationState,
} from './conversation-state';
import type { AgentsMode } from './mode';
import type { AgentConversationEntity } from './recent-conversations';
import {
  type Attention,
  isWaitingOnYou,
  sessionAttention,
  sessionNotice,
} from './session-attention';

export type StatusFilter = 'waiting' | 'working' | 'unread' | 'idle';
export type PullRequestFilter = 'open' | 'draft' | 'merged' | 'closed' | 'none';
export type ConversationGrouping = 'none' | 'status';

/** Values are ORed inside a category and categories are ANDed. */
export type ConversationFilters = {
  type: AgentsMode[];
  status: StatusFilter[];
  pullRequest: PullRequestFilter[];
};

export type ConversationFilterCategory = keyof ConversationFilters;

export const EMPTY_CONVERSATION_FILTERS: ConversationFilters = {
  type: [],
  status: [],
  pullRequest: [],
};

/** What the sidebar knows about a row, independent of its entity shape. */
export type ConversationFacts = {
  mode: AgentsMode;
  state: ConversationState;
  unread: boolean;
  pullRequest: Exclude<PullRequestFilter, 'none'> | null;
  /** Needs you now, or Stopped and unopened past the nudge delay. */
  waitingOnYou?: boolean;
};

export function conversationFacts(
  conversation: AgentConversationEntity,
  mode: AgentsMode,
  unread: boolean
): ConversationFacts {
  if (conversation.type !== 'agent_session')
    return { mode, state: 'dormant', unread, pullRequest: null };
  return {
    mode,
    state: conversationState(conversation.status, conversation.turnState),
    unread,
    pullRequest: conversation.pullRequestState ?? null,
  };
}

function hasStatus(facts: ConversationFacts, status: StatusFilter): boolean {
  return match(status)
    .with('waiting', () => facts.state === 'waiting')
    .with(
      'working',
      () => facts.state === 'working' || facts.state === 'starting'
    )
    .with('idle', () => facts.state === 'dormant')
    .with('unread', () => facts.unread)
    .exhaustive();
}

function hasPullRequest(
  facts: ConversationFacts,
  pullRequest: PullRequestFilter
): boolean {
  // Chats never open pull requests, so "none" means a code session without one.
  if (pullRequest === 'none')
    return facts.mode === 'code' && facts.pullRequest === null;
  return facts.pullRequest === pullRequest;
}

function matchesCategory<Value>(
  selected: readonly Value[],
  test: (value: Value) => boolean
): boolean {
  return selected.length === 0 || selected.some(test);
}

export function conversationMatchesFilters(
  facts: ConversationFacts,
  filters: ConversationFilters
): boolean {
  return (
    matchesCategory(filters.type, (mode) => facts.mode === mode) &&
    matchesCategory(filters.status, (status) => hasStatus(facts, status)) &&
    matchesCategory(filters.pullRequest, (pullRequest) =>
      hasPullRequest(facts, pullRequest)
    )
  );
}

export function activeFilterCount(filters: ConversationFilters): number {
  return (
    filters.type.length + filters.status.length + filters.pullRequest.length
  );
}

export type ConversationGroup<Item> = {
  id: string;
  /** Undefined when the list is not grouped and needs no heading. */
  label: string | undefined;
  /**
   * Whether the heading shows how many rows the group holds. Counts cover the
   * loaded pages only: active sessions are recent, so their groups are whole on
   * the first page, but the catch-all grows with every page, so it has none.
   */
  counted: boolean;
  items: Item[];
};

type GroupDefinition = {
  id: string;
  label: string;
  counted: boolean;
  contains: (facts: ConversationFacts) => boolean;
};

const STATUS_GROUPS: GroupDefinition[] = [
  {
    id: 'waiting',
    label: 'Needs you',
    counted: true,
    contains: (facts) => facts.state === 'waiting',
  },
  {
    id: 'working',
    label: 'Working',
    counted: true,
    contains: (facts) =>
      facts.state === 'working' || facts.state === 'starting',
  },
  {
    id: 'recent',
    label: 'Recent',
    counted: false,
    contains: (facts) => facts.state === 'dormant',
  },
];

function ungrouped<Item>(items: readonly Item[]): ConversationGroup<Item>[] {
  return [{ id: 'all', label: undefined, counted: false, items: [...items] }];
}

/**
 * Splits an ordered list into headed sections, dropping empty ones. A list
 * that is all Recent needs no heading, so it stays ungrouped.
 */
export function groupConversations<Item>(
  items: readonly Item[],
  factsOf: (item: Item) => ConversationFacts,
  grouping: ConversationGrouping
): ConversationGroup<Item>[] {
  if (grouping === 'none') return ungrouped(items);
  const groups = STATUS_GROUPS.map((definition) => ({
    id: definition.id,
    label: definition.label,
    counted: definition.counted,
    items: items.filter((item) => definition.contains(factsOf(item))),
  })).filter((group) => group.items.length > 0);
  const onlyRecent = groups.length === 1 && !groups[0]?.counted;
  return onlyRecent ? ungrouped(items) : groups;
}

/** Whether a notification counts as read, with any local mark-read applied. */
export type NotificationReadCheck = (
  notification: Parameters<typeof notificationIsRead>[0]
) => boolean;

/** A conversation's attention state from its turn and attached notifications. */
export function conversationAttention(
  conversation: AgentConversationEntity,
  isRead: NotificationReadCheck = notificationIsRead
): Attention {
  const notices = (conversation.notifications?.() ?? []).map((notification) =>
    sessionNotice(notification, isRead(notification))
  );
  if (conversation.type !== 'agent_session')
    return sessionAttention({ notices });
  const updated = conversation.updatedAt
    ? new Date(conversation.updatedAt).getTime()
    : Number.NaN;
  return sessionAttention({
    turnState: conversation.turnState,
    archived: isSessionArchived(conversation),
    notices,
    activityAt: Number.isNaN(updated) ? undefined : updated,
    liveActivity: useSessionActivity(() => conversation.id)() !== undefined,
  });
}

/** Facts plus whether the row belongs under Waiting on you at `now`. */
export function conversationFactsAt(
  conversation: AgentConversationEntity,
  mode: AgentsMode,
  unread: boolean,
  now: number,
  nudgeDelayMs: number,
  isRead: NotificationReadCheck = notificationIsRead
): ConversationFacts {
  return {
    ...conversationFacts(conversation, mode, unread),
    waitingOnYou: isWaitingOnYou(
      conversationAttention(conversation, isRead),
      now,
      nudgeDelayMs
    ),
  };
}
