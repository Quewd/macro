import { waitingSince } from '@app/features/home/core/waiting';
import { unreadFilterFn } from '@entity/utils/filter';
import {
  type AgentConversationEntity,
  conversationTimestamp,
} from './recent-conversations';
import type { SessionStatus } from './session-status';

/**
 * When an Agents row started waiting for the person, as Home's rows read it:
 * unread (something new since it was opened) or waiting on an answer. The
 * row then shows a blue title and a wait clock instead of the unread dot.
 */
export function conversationWaitingSince(
  conversation: AgentConversationEntity,
  waiting: boolean
): number | undefined {
  if (!waiting && !unreadFilterFn(conversation)) return undefined;
  const attached = conversation.notifications;
  return waitingSince(
    typeof attached === 'function' ? attached() : undefined,
    conversationTimestamp(conversation)
  );
}

/**
 * A row that shows its wait clock drops the unread and needs-you dots from
 * its status; working and failed still show.
 */
export function withoutUnreadDot(
  status: SessionStatus,
  hasClock: boolean
): SessionStatus {
  return hasClock && (status === 'unread' || status === 'waiting')
    ? 'idle'
    : status;
}
