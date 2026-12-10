import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import {
  canShellGoBack,
  shellGoBack,
} from '@components/app/split-layout/shell-back';
import { TOKENS } from '@core/hotkey/tokens';
import { fireAndForget } from '@core/util/fireAndForget';
import { isDesktopPlatform } from '@core/util/platform';
import NotePencilIcon from '@icon/system/regular/note-pencil.svg';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Button } from '@ui';
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { splitAside } from '../view-shell/split-aside-registry';
import {
  QuewdBackIcon,
  QuewdForwardIcon,
  QuewdPanelIcon,
} from './sidebar-next/quewd-icons';
import { startNewChat } from './start-new-chat';
import {
  setTitleBarControlsEnd,
  TITLE_BAR_HEIGHT,
  titleBarControlsEnd,
  titleBarControlsStart,
} from './title-bar-layout';

const SURFACE = 'desktop-title-bar';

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

  // Full screen hides the traffic lights: the controls move to the edge.
  const [lightsShown, setLightsShown] = createSignal(true);
  watchFullscreen((fullscreen) => setLightsShown(!fullscreen));
  const controlsStart = () => titleBarControlsStart(lightsShown());

  // Pages read where the controls end so their title starts past them.
  let controls: HTMLDivElement | undefined;
  createEffect(
    on([controlsStart, () => firstAside()?.canCollapse()], () => {
      const group = controls;
      if (!group) return;
      const publish = () =>
        setTitleBarControlsEnd(group.getBoundingClientRect().right);
      const resize = new ResizeObserver(publish);
      resize.observe(group);
      publish();
      onCleanup(() => resize.disconnect());
    })
  );
  onCleanup(() => setTitleBarControlsEnd(0));

  // The row spans the rail and an open navigation, so all of it drags.
  const width = () => Math.max(navEdge(), titleBarControlsEnd() + 8);

  return (
    // No bar: one 44px row floats over the top of the rail and navigation,
    // which start below it. The traffic lights (`trafficLightPosition`
    // x 16, y 25) centre 22.5px down, the controls after them 22px down:
    // the navigation toggle, Back, Forward and New, evenly spaced (Codex).
    <div
      data-tauri-drag-region
      data-desktop-title-bar
      class="absolute top-0 left-0 z-window-controls flex items-center select-none"
      style={{
        width: `${width()}px`,
        height: `${TITLE_BAR_HEIGHT}px`,
        'padding-left': `${controlsStart()}px`,
      }}
    >
      <div
        ref={controls}
        data-tauri-drag-region
        data-title-bar-controls
        class="flex items-center gap-px"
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
        {/* New starts a new chat, as the navigation's and phone menu's New. */}
        <Button
          aria-label={t('nav.newChat')}
          tooltip={{ content: t('nav.newChat') }}
          variant="ghost"
          size="icon-sm"
          data-title-bar-new=""
          onClick={newChat}
        >
          <NotePencilIcon class="size-[18px]" />
        </Button>
      </div>
    </div>
  );
}

function newChat() {
  const manager = globalSplitManager();
  if (manager) startNewChat(manager);
}

/** Reports the window entering and leaving full screen (desktop app only). */
function watchFullscreen(onChange: (fullscreen: boolean) => void) {
  if (!isDesktopPlatform()) return;
  const window = getCurrentWindow();
  // A drag-resize sends many events: ask once a frame, and keep only the
  // latest answer so a late reply never undoes a newer one.
  let asked = 0;
  let frame = 0;
  const sync = async () => {
    const request = ++asked;
    const fullscreen = await window.isFullscreen();
    if (request === asked) onChange(fullscreen);
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => fireAndForget(sync(), SURFACE));
  };
  fireAndForget(sync(), SURFACE);
  const unlisten = window.onResized(schedule);
  onCleanup(() => {
    cancelAnimationFrame(frame);
    fireAndForget(stopListening(unlisten), SURFACE);
  });
}

async function stopListening(unlisten: Promise<UnlistenFn>): Promise<void> {
  const stop = await unlisten;
  // UnlistenFn returns the unlisten IPC promise despite its void type.
  fireAndForget(stop(), SURFACE);
}
