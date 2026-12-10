import { onCleanup } from 'solid-js';

/**
 * Home's own "start a new chat" for each open Home split, so the create
 * panel's New chat stays in Home (composer beside the list) when Home is
 * the active split. Keyed by split id; unregistered when Home unmounts.
 */
const HOME_NEW_CHAT_BY_SPLIT = new Map<string, () => void>();

export function registerHomeNewChat(splitId: string, startNewChat: () => void) {
  HOME_NEW_CHAT_BY_SPLIT.set(splitId, startNewChat);
  onCleanup(() => {
    if (HOME_NEW_CHAT_BY_SPLIT.get(splitId) === startNewChat)
      HOME_NEW_CHAT_BY_SPLIT.delete(splitId);
  });
}

/** Starts a new chat in that Home split; false when it is not Home. */
export function runHomeNewChat(splitId: string | undefined): boolean {
  const startNewChat = splitId
    ? HOME_NEW_CHAT_BY_SPLIT.get(splitId)
    : undefined;
  if (!startNewChat) return false;
  startNewChat();
  return true;
}
