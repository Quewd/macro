import { isSessionArchived } from '@service-agent-harness/session-archive';
import { conversationState } from './conversation-state';
import {
  type AgentConversationEntity,
  conversationTimestamp,
} from './recent-conversations';
import type { SessionStatus } from './session-status';

/** A chat idle longer than this is a past chat: it waits for nobody. */
export const PAST_CHAT_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the chat spoke last and waits for the person's reply, which is what
 * draws its title blue. Opening it changes nothing; replying does, because a
 * turn is open again. A chat blocked on a permission or a question, one still
 * working, one whose turn failed, an archived one and a past one are not.
 */
export function awaitsReply(
  conversation: AgentConversationEntity,
  now: number
): boolean {
  if (now - conversationTimestamp(conversation) > PAST_CHAT_AFTER_MS)
    return false;
  // A plain chat answers in place, so its last message is the agent's.
  if (conversation.type !== 'agent_session') return true;
  return (
    !isSessionArchived(conversation) &&
    conversation.turnState !== 'failed' &&
    conversationState(conversation.status, conversation.turnState) ===
      'dormant' &&
    // A session nobody has written to yet has said nothing.
    conversation.status !== 'no_messages'
  );
}

/**
 * The blue title says a row is new or waiting for a reply, so its dot does
 * not repeat it. Needs you keeps its mark unless the title is blue; working
 * and failed always show.
 */
export function withoutUnreadDot(
  status: SessionStatus,
  awaitingReply: boolean
): SessionStatus {
  if (status === 'unread') return 'idle';
  return status === 'waiting' && awaitingReply ? 'idle' : status;
}
