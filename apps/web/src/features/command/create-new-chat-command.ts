import { t } from '@app/lib/i18n';
import ChatCircleIcon from '@icon/system/regular/chat-circle.svg';
import { NEW_CHAT_CREATABLE_ID } from './core/create-menu-details';
import type { CreatableBlock } from './types';

/**
 * The create panel's first entry: a new, separate chat thread (not Q's
 * ongoing one). The host decides where the empty composer opens.
 */
export function createNewChatCommand(actions: {
  open: (newSplit: boolean) => void;
  close: () => void;
}): CreatableBlock {
  return {
    id: NEW_CHAT_CREATABLE_ID,
    get label() {
      return t('create.newChatLabel');
    },
    icon: ChatCircleIcon,
    description: () => t('create.newChatDescription'),
    get launcherHint() {
      return t('create.newChatHint');
    },
    keywords: ['new', 'chat', 'thread', 'ask', 'agent', 'conversation'],
    blockName: 'agent',
    registrationType: 'add',
    runWithInputFocused: false,
    keyDownHandler: () => {
      actions.close();
      actions.open(false);
      return true;
    },
  };
}
