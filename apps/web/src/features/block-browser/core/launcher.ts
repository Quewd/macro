import type { SplitContent } from '@components/app/split-layout/layoutManager';

/** The launcher's "Open" row lists these creatables first, in this order. */
const LEADING: readonly string[] = [
  'md',
  'spreadsheet',
  'canvas',
  'slides',
  'database',
];

/**
 * The create menu's entries in the launcher's order: document, sheet, canvas
 * (whiteboard), deck and database first, then every other creatable in the
 * create menu's own order. The create menu's Agent entry is left out: the
 * launcher's own Agent chat tile asks which agent and opens the chat in this
 * split, where Agent would reuse an Agents split already open elsewhere.
 */
export function launcherTiles<T extends { blockName: string }>(
  blocks: readonly T[]
): T[] {
  const rank = (block: T) => {
    const index = LEADING.indexOf(block.blockName);
    return index === -1 ? LEADING.length : index;
  };
  return blocks
    .filter((block) => block.blockName !== 'agent')
    .map((block, order) => ({ block, order }))
    .sort((a, b) => rank(a.block) - rank(b.block) || a.order - b.order)
    .map(({ block }) => block);
}

/**
 * A new conversation with `agent`, for one split: each call is a new request,
 * so picking the same agent in two splits starts two conversations.
 */
export function agentChatContent(agent: {
  id: string;
  kind: 'agent' | 'coder';
}): SplitContent {
  return {
    type: 'component',
    id: 'agents',
    params: {
      agentPage: 'new',
      agentPageRequest: crypto.randomUUID(),
      focusComposer: crypto.randomUUID(),
      composerAgentId: agent.id,
      composerMode: agent.kind === 'coder' ? 'code' : 'chat',
    },
  };
}

/** The agents the launcher's Agent chat offers: every one that can start now. */
export function agentChatChoices<
  T extends { kind: 'agent' | 'coder'; unavailableReason?: string },
>(roster: readonly T[]): T[] {
  return roster.filter((agent) => !agent.unavailableReason);
}
