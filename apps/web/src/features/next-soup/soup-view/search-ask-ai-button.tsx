import {
  openChatWithInputReplacingSplit,
  openChatWithMessageReplacingSplit,
} from '@app/features/chat/ChatWithAgentButton';
import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { registerHotkey } from '@core/hotkey/hotkeys';
import { TOKENS } from '@core/hotkey/tokens';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button, Hotkey } from '@ui';
import { createSignal, onCleanup } from 'solid-js';
import { useSoupView } from './soup-view-context';

export function SearchAskAiButton() {
  const soupView = useSoupView();
  const panel = useSplitPanelOrThrow();

  const [isAsking, setIsAsking] = createSignal(false);
  const askAi = async () => {
    if (isAsking()) return;
    setIsAsking(true);
    try {
      const query = soupView.searchText().trim();
      if (query) {
        await openChatWithMessageReplacingSplit(query, panel.handle);
      } else {
        await openChatWithInputReplacingSplit('', panel.handle);
      }
    } finally {
      setIsAsking(false);
    }
  };

  const askAiHotkey = registerHotkey({
    hotkey: 'cmd+enter',
    hotkeyToken: TOKENS.soup.askAi,
    scopeId: panel.splitHotkeyScope,
    description: t('entityActions.askQuewd'),
    keyDownHandler: () => {
      fireAndForget(askAi(), 'soup-view');
      return true;
    },
    runWithInputFocused: true,
  });
  onCleanup(askAiHotkey.dispose);

  return (
    <Button
      variant="ghost"
      size="md"
      tooltip={t('entityActions.askQuewd')}
      // A narrow header gives its room to the search field; Cmd+Enter still asks.
      class="shrink-0 hidden @min-[560px]/split-header:inline-flex"
      disabled={isAsking()}
      onClick={askAi}
    >
      <span class="font-medium">{t('entityActions.askQuewd')}</span>
      <Hotkey shortcut={askAiHotkey.hotkey()} theme="subtle" />
    </Button>
  );
}
