import { createContext, type JSX, useContext } from 'solid-js';
import type { ConversationState } from '../../core/conversation-state';
import type { AgentsMode } from '../../core/mode';
import type { Attention } from '../../core/session-attention';

export type ConversationRowProps = {
  id: string;
  title: string;
  kind: AgentsMode;
  state: ConversationState;
  active?: boolean;
  unread?: boolean;
  failed?: boolean;
  waiting?: boolean;
  /**
   * When the row started waiting for the person (unread or needs an answer):
   * a blue title and a wait clock replace the dot.
   */
  waitingSince?: number;
  /** Working, Needs you, Stopped or Done, with the unread count. */
  attention?: Attention;
  untitled?: boolean;
  onOpen?: (event: MouseEvent) => void;
  children: JSX.Element;
};

export const ConversationRowContext = createContext<{
  row: ConversationRowProps;
  setTitleElement: (element: HTMLSpanElement) => void;
}>();

export function useConversationRow() {
  const context = useContext(ConversationRowContext);
  if (!context) throw new Error('ConversationRowRoot is required');
  return context.row;
}

export function useConversationRowTitleRef() {
  const context = useContext(ConversationRowContext);
  if (!context) throw new Error('ConversationRowRoot is required');
  return context.setTitleElement;
}
