import { t } from '@app/lib/i18n';
import { conversationStart } from '../core/conversation-start';
import type { AgentConversationEntity } from '../core/recent-conversations';

/**
 * A conversation as every list names it: the day it started, then its topic
 * ("12.12.26 Fix login"). Display only; the stored name never changes.
 */
export function datedConversationTitle(
  conversation: Pick<AgentConversationEntity, 'type' | 'name' | 'createdAt'>
): string {
  const title =
    conversation.name ||
    (conversation.type === 'agent_session'
      ? t('agentWork.untitledConversation')
      : t('agentWork.untitledChat'));
  const start = conversationStart(conversation.createdAt);
  return start ? t('agentWork.datedTitle', { date: start.date, title }) : title;
}
