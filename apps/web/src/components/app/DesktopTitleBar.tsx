import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { defaultPageContent } from '@components/app/sidebar-next/default-page';
import { splitBackInterceptor } from '@components/app/split-layout/back-interceptor';
import { splitBackFallback } from '@components/app/split-layout/components/SplitBackButton';
import { DesktopTabStrip } from '@components/app/tab-layout/DesktopTabStrip';
import { TOKENS } from '@core/hotkey/tokens';
import CaretLeftIcon from '@icon/system/regular/caret-left.svg';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import ColumnsPlusIcon from '@icon/system/regular/columns-plus-right.svg';
import SidebarIcon from '@icon/system/regular/sidebar-simple.svg';
import { Button } from '@ui';
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { splitAside } from '../view-shell/split-aside-registry';

export function DesktopTitleBar() {
  const activeSplit = () => globalSplitManager()?.activeSplit();
  const firstAside = () => splitAside(globalSplitManager()?.splits().at(0)?.id);
  // Where the navigation ends: the page's surface and its one divider run
  // from there up through the bar, while rail and navigation stay one colour.
  const [navEdge, setNavEdge] = createSignal(0);
  createEffect(
    on(
      () => globalSplitManager()?.splits().at(0)?.id,
      (firstId) => {
        const navigation = () =>
          document.querySelector(
            `[data-split-id="${firstId}"] [data-view-shell-aside]`
          ) ?? document.querySelector('[data-ui="sidebar-rail"]');
        const measure = () =>
          setNavEdge(navigation()?.getBoundingClientRect().right ?? 0);
        const observer = new ResizeObserver(measure);
        const frame = requestAnimationFrame(() => {
          const element = navigation();
          if (element) observer.observe(element);
          observer.observe(document.body);
          measure();
        });
        onCleanup(() => {
          cancelAnimationFrame(frame);
          observer.disconnect();
        });
      }
    )
  );
  const backFallback = () => {
    const content = activeSplit()?.content();
    return content ? splitBackFallback(content) : undefined;
  };

  return (
    // `pt-1` centers the controls 22px down, on the traffic lights
    // (`trafficLightPosition` in the Tauri macOS config), not on the 40px bar.
    <div
      data-tauri-drag-region
      data-desktop-title-bar
      class="absolute inset-x-0 top-0 z-10 flex h-[40px] items-center justify-between pt-1 pl-[80px] pr-3 select-none"
    >
      <div
        aria-hidden="true"
        data-tauri-drag-region
        class="pointer-events-none absolute inset-y-0 right-0 -z-10 border-l border-edge-frame bg-panel"
        style={{ left: `${navEdge()}px` }}
      />
      <div class="flex items-center gap-1">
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
                <SidebarIcon class="size-4" />
              </Button>
            );
          }}
        </Show>
        <Button
          aria-label={t('splitMenu.goBack')}
          tooltip={{
            content: t('splitMenu.goBack'),
            hotkey: TOKENS.split.go.back,
          }}
          variant="ghost"
          size="icon-sm"
          disabled={!activeSplit()?.canGoBack() && !backFallback()}
          onClick={() => {
            if (splitBackInterceptor()?.()) return;
            const split = activeSplit();
            if (!split) return;
            if (split.canGoBack()) {
              split.goBack();
              return;
            }
            // A cold link to an item goes Back to its section (the nav map).
            const next = backFallback();
            if (next) split.replace({ next, mergeHistory: true });
          }}
        >
          <CaretLeftIcon class="size-4" />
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
          <CaretRightIcon class="size-4" />
        </Button>
      </div>
      <div
        data-tauri-drag-region
        class="flex h-full min-w-0 flex-1 items-center"
      >
        <DesktopTabStrip />
      </div>
      <Show when={globalSplitManager()}>
        {(manager) => {
          const activeId = () => manager().activeSplitId();
          /** Room to split the active split toward `side`; with none active, room at the end. */
          const canSplit = (side: 'right' | 'below') => {
            const active = activeId();
            if (!active) return manager().canAppendSplit();

            return manager().canSplit(active, side);
          };
          /** Opens the default page splitting the active split toward `side`. */
          const openDefaultPage = (side: 'right' | 'below') => {
            const active = activeId();
            manager().openWithSplit(defaultPageContent(), {
              preferNewSplit: true,
              allowDuplicate: true,
              replaceWhenFull: false,
              activate: true,
              beside: active && { split: active, side },
            });
          };

          return (
            <div class="flex items-center gap-1">
              {/* Splitting below stays on its hotkey and the split menu;
                  the bar offers only left-to-right. */}
              <Button
                aria-label={t('splitMenu.newSplit')}
                tooltip={{
                  content: t('splitMenu.newSplit'),
                  hotkey: TOKENS.global.createNewSplit,
                }}
                variant="ghost"
                size="icon-sm"
                disabled={!canSplit('right')}
                onClick={() => openDefaultPage('right')}
              >
                <ColumnsPlusIcon class="size-4" />
              </Button>
            </div>
          );
        }}
      </Show>
    </div>
  );
}
