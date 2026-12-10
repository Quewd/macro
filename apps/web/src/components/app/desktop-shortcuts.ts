import { requestHomeComposerFocus } from '@app/features/home/composer-focus-request';
import { t } from '@app/lib/i18n';
import { registerHotkey } from '@core/hotkey/hotkeys';
import { TOKENS } from '@core/hotkey/tokens';
import type { ValidHotkey } from '@core/hotkey/types';
import { isDesktopPlatform } from '@core/util/platform';
import { navigateToSidebarView } from './app-sidebar/sidebar';
import type { useSplitLayout } from './split-layout/layout';

type OpenWithSplitFn = ReturnType<typeof useSplitLayout>['openWithSplit'];

/**
 * Settings' keys. The desktop app uses the macOS standard Cmd+, (listed first
 * so tooltips and the shortcut sheet show it) and keeps Cmd+;. Browsers keep
 * Cmd+, for their own settings, so the web has only Cmd+;.
 */
export function settingsHotkeys(): ValidHotkey | ValidHotkey[] {
  return isDesktopPlatform() ? ['cmd+,', 'cmd+;'] : 'cmd+;';
}

/** Opens Home and asks its Q composer to take focus, as New Chat does. */
export function startNewChat(openWithSplit: OpenWithSplitFn): void {
  navigateToSidebarView({
    viewId: 'home',
    shiftKey: false,
    openWithSplit,
    referredFrom: 'hotkey',
  });
  requestHomeComposerFocus();
}

/**
 * Cmd+N for a new Q chat, desktop only: browsers never pass Cmd+N to the page.
 * The desktop File > New Chat menu item takes the key first on macOS and runs
 * the same `startNewChat`.
 */
export function registerNewChatHotkey(openWithSplit: OpenWithSplitFn): void {
  if (!isDesktopPlatform()) return;

  registerHotkey({
    hotkeyToken: TOKENS.global.newChat,
    hotkey: 'cmd+n',
    scopeId: 'global',
    description: () => t('nav.newChat'),
    keywords: ['new chat', 'q', 'ask'],
    runWithInputFocused: true,
    keyDownHandler: (event) => {
      event?.preventDefault();
      startNewChat(openWithSplit);
      return true;
    },
  });
}
