import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { isMobileWeb } from '@core/mobile/isMobileWeb';
import SidebarIcon from '@icon/system/regular/sidebar-simple.svg';
import { Button } from '@ui';
import { type JSX, type ParentProps, Show, useContext } from 'solid-js';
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
        data-header-icon=""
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

/**
 * The phone website's top bar for a page without a header of its own
 * (quewd.com's phone bar, ChatGPT's): the menu at the left edge, the title in
 * the middle, one action at the right. Floats over the pane like the shell's
 * other touch chrome.
 */
export function MobileWebTopBar(props: {
  title: JSX.Element;
  trailing?: JSX.Element;
}) {
  return (
    <header
      data-mobile-web-top-bar=""
      class="pointer-events-none absolute inset-x-0 top-0 z-mobile-nav-bar grid h-[calc(var(--safe-top,0px)+var(--mobile-header-button-size))] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-(--mobile-header-edge) pt-(--safe-top)"
    >
      <div class="flex min-w-0 items-center">
        <MobileWebMenuButton />
      </div>
      <div class="min-w-0 truncate text-center text-base font-semibold text-ink">
        {props.title}
      </div>
      <div class="pointer-events-auto flex min-w-0 items-center justify-end">
        {props.trailing}
      </div>
    </header>
  );
}

/**
 * A page's centred title inside its own floating header row on the phone
 * website (ChatGPT's, Claude's and Grok's phone bars: menu left, title in the
 * middle, actions right). The row must be `relative`; the title centres on the
 * whole row, not the gap between its controls, and leaves room for one island
 * at the left and two at the right. Renders nothing off the phone website.
 */
export function MobileWebTitle(props: {
  children: JSX.Element;
  hidden?: boolean;
}) {
  return (
    <Show when={isMobileWeb() && !props.hidden}>
      <h1
        data-mobile-web-title=""
        class="pointer-events-none absolute inset-x-0 top-0 m-0 flex h-(--mobile-header-button-size) items-center justify-center"
      >
        <span class="min-w-0 max-w-[calc(100%-12rem)] truncate text-center text-base font-semibold text-ink">
          {props.children}
        </span>
      </h1>
    </Show>
  );
}
