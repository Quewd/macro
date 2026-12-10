import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { isMobileWeb } from '@core/mobile/isMobileWeb';
import SidebarIcon from '@icon/system/regular/sidebar-simple.svg';
import { Button } from '@ui';
import { type ParentProps, Show, useContext } from 'solid-js';
import { Portal } from 'solid-js/web';
import { SplitPanelContext } from '../split-layout/context';
import { MobileWebMenuState } from './mobile-web-menu-state';

/** The id of the page in the front pane, if it is a component page. */
export function foregroundPageId(): string | undefined {
  const content = globalSplitManager()?.activeSplit()?.content();
  if (!content) return undefined;
  return content.type === 'component' ? content.id : content.type;
}

/**
 * The top bar's menu button on the phone website, at its left edge where
 * quewd.com and ChatGPT put theirs: the panel glyph in a chrome island.
 * Renders nothing elsewhere.
 */
export function MobileWebMenuButton() {
  return (
    <Show when={isMobileWeb()}>
      <Button
        aria-label={t('nav.openMenu')}
        aria-expanded={MobileWebMenuState.open()}
        data-mobile-web-menu-button=""
        variant="ghost"
        size="icon-md"
        finish="island"
        class="pointer-events-auto shrink-0"
        onClick={() => MobileWebMenuState.setOpen(true)}
      >
        <SidebarIcon class="size-6 shrink-0" />
      </Button>
    </Show>
  );
}

/**
 * Puts a page's own list under the menu's sections while the menu is open:
 * Home's feed, or a view's navigation. Only the front pane's list goes there;
 * a phone keeps the pane behind it mounted for swipe-back.
 */
export function MobileWebMenuSection(props: ParentProps) {
  const panel = useContext(SplitPanelContext);
  const front = () =>
    !panel || globalSplitManager()?.activeSplitId() === panel.handle.id;
  return (
    <Show when={front() && MobileWebMenuState.slot()}>
      {(slot) => (
        <Portal mount={slot()} ref={(div) => (div.style.display = 'contents')}>
          {props.children}
        </Portal>
      )}
    </Show>
  );
}

