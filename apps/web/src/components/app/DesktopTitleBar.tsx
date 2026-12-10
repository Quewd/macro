import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import {
  canShellGoBack,
  shellGoBack,
} from '@components/app/split-layout/shell-back';
import { TOKENS } from '@core/hotkey/tokens';
import { Button } from '@ui';
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { splitAside } from '../view-shell/split-aside-registry';
import {
  QuewdBackIcon,
  QuewdForwardIcon,
  QuewdPanelIcon,
} from './sidebar-next/quewd-icons';

/**
 * Where the floating window controls end, from the window's left edge: the
 * traffic lights (82px), the navigation toggle, and Back and Forward. A first
 * split whose navigation is hidden starts its title row past this.
 */
export const TITLE_BAR_CONTROLS_END = 198;

export function DesktopTitleBar() {
  const activeSplit = () => globalSplitManager()?.activeSplit();
  const firstAside = () => splitAside(globalSplitManager()?.splits().at(0)?.id);
  // Where the navigation ends: the controls span the rail and navigation.
  const [navEdge, setNavEdge] = createSignal(0);
  createEffect(
    on(
      () => globalSplitManager()?.splits().at(0)?.id,
      (firstId) => {
        const navigation = () =>
          document.querySelector(
            `[data-split-id="${firstId}"] [data-view-shell-aside]`
          ) ?? document.querySelector('[data-ui="sidebar-rail"]');
        // A collapsed navigation has no width: the page then starts at the
        // split's own edge.
        const measure = () => {
          const aside = navigation()?.getBoundingClientRect();
          const split = document
            .querySelector(`[data-split-id="${firstId}"]`)
            ?.getBoundingClientRect();
          setNavEdge(aside?.width ? aside.right : (split?.left ?? 0));
        };
        const resize = new ResizeObserver(measure);
        // The split swaps its navigation as it changes view: follow the
        // current one.
        let observed: Element | null = null;
        const follow = () => {
          const element = navigation();
          if (element !== observed) {
            if (observed) resize.unobserve(observed);
            if (element) resize.observe(element);
            observed = element;
          }
          measure();
        };
        const swaps = new MutationObserver(follow);
        const frame = requestAnimationFrame(() => {
          resize.observe(document.body);
          const split = document.querySelector(`[data-split-id="${firstId}"]`);
          if (split) swaps.observe(split, { childList: true, subtree: true });
          follow();
        });
        onCleanup(() => {
          cancelAnimationFrame(frame);
          resize.disconnect();
          swaps.disconnect();
        });
      }
    )
  );

  // Collapsed navigation leaves the toggle and arrows side by side over the
  // page's title row (whose first split makes room for them).
  const width = () => Math.max(navEdge(), TITLE_BAR_CONTROLS_END);

  return (
    // No bar: the controls float over the top of the rail and navigation,
    // which run to the window's top edge. They center 20px down, on the
    // traffic lights (`trafficLightPosition` x 20, y 18 in the Tauri macOS
    // config: the red light's center 27px in and 20px down, as in Codex),
    // and the toggle's center sits 96px in.
    <div
      data-tauri-drag-region
      data-desktop-title-bar
      class="absolute top-0 left-0 z-window-controls flex h-[40px] items-center justify-between gap-1 pr-2 pl-[82px] select-none"
      style={{ width: `${width()}px` }}
    >
      {/* The first split's navigation toggle sits beside the window buttons. */}
      <Show when={firstAside()?.canCollapse() && firstAside()}>
        {(aside) => {
          const label = () =>
            aside().isCollapsed()
              ? t('nav.showNavigation')
              : t('nav.hideNavigation');
          return (
            <Button
              aria-label={label()}
              tooltip={{
                content: label(),
                hotkey: TOKENS.workspace.toggleNavigation,
              }}
              variant="ghost"
              size="icon-sm"
              data-title-bar-sidebar-toggle=""
              onClick={() => aside().toggle()}
            >
              <QuewdPanelIcon class="size-[18px]" />
            </Button>
          );
        }}
      </Show>
      <div data-tauri-drag-region class="h-full min-w-0 flex-1" />
      <div class="flex items-center gap-1">
        <Button
          aria-label={t('splitMenu.goBack')}
          tooltip={{
            content: t('splitMenu.goBack'),
            hotkey: TOKENS.split.go.back,
          }}
          variant="ghost"
          size="icon-sm"
          disabled={!canShellGoBack()}
          onClick={() => shellGoBack()}
        >
          <QuewdBackIcon class="size-[18px]" />
        </Button>
        <Button
          aria-label={t('splitMenu.goForward')}
          tooltip={{
            content: t('splitMenu.goForward'),
            hotkey: TOKENS.split.go.forward,
          }}
          variant="ghost"
          size="icon-sm"
          disabled={!activeSplit()?.canGoForward()}
          onClick={() => activeSplit()?.goForward()}
        >
          <QuewdForwardIcon class="size-[18px]" />
        </Button>
      </div>
    </div>
  );
}
