import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import {
  canShellGoBack,
  shellGoBack,
} from '@components/app/split-layout/shell-back';
import { TOKENS } from '@core/hotkey/tokens';
import { isDesktopPlatform } from '@core/util/platform';
import NotePencilIcon from '@icon/system/regular/note-pencil.svg';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Button } from '@ui';
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { navigationPanel } from '../view-shell/navigation-panel';
import {
  QuewdBackIcon,
  QuewdForwardIcon,
  QuewdPanelIcon,
} from './sidebar-next/quewd-icons';
import { startNewChat } from './start-new-chat';
import {
  navControlsOffset,
  setTitleBarControlsEnd,
  TITLE_BAR_HEIGHT,
  titleBarControlsEnd,
  titleBarControlsStart,
} from './title-bar-layout';
import { type FullscreenSource, watchFullscreen } from './window-fullscreen';

export function DesktopTitleBar(props: {
  /** The window to follow into full screen; the app's own by default. */
  fullscreen?: FullscreenSource;
}) {
  const activeSplit = () => globalSplitManager()?.activeSplit();
  // Where the navigation ends: the controls span the side panel.
  const [navEdge, setNavEdge] = createSignal(0);
  createEffect(
    on(navigationPanel.element, (panel) => {
      if (!panel) {
        setNavEdge(0);
        return;
      }
      // The panel's width is animated: its own resizes follow the motion.
      const measure = () => setNavEdge(panel.getBoundingClientRect().right);
      const resize = new ResizeObserver(measure);
      resize.observe(panel);
      measure();
      onCleanup(() => resize.disconnect());
    })
  );

  // Full screen hides the traffic lights: the controls move to the edge.
  const [lightsShown, setLightsShown] = createSignal(true);
  const fullscreenSource =
    props.fullscreen ?? (isDesktopPlatform() ? getCurrentWindow() : undefined);
  if (fullscreenSource)
    watchFullscreen(fullscreenSource, (fullscreen) =>
      setLightsShown(!fullscreen)
    );
  const controlsStart = () => titleBarControlsStart(lightsShown());
  const toggleLabel = () =>
    navigationPanel.isOpen()
      ? t('nav.hideNavigation')
      : t('nav.showNavigation');

  // New shows only while the side panel, which has its own, is closed.
  const newShown = () =>
    !navigationPanel.isMounted() || !navigationPanel.isOpen();

  // Back, Forward and New end at the open navigation's edge line and slide
  // back beside the toggle as it closes, frame by frame with the panel.
  let controls: HTMLDivElement | undefined;
  let history: HTMLDivElement | undefined;
  const [historyOffset, setHistoryOffset] = createSignal(0);
  createEffect(
    on([navEdge, controlsStart, navigationPanel.isMounted, newShown], () => {
      const group = history;
      if (!group) return;
      const start =
        group.getBoundingClientRect().left -
        (Number.parseFloat(group.style.marginLeft) || 0);
      setHistoryOffset(
        navControlsOffset({
          start,
          width: group.offsetWidth,
          edge: navEdge(),
        })
      );
    })
  );

  // Pages read where the controls end so their title starts past them.
  createEffect(
    on([controlsStart, navigationPanel.isMounted], () => {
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

  // The row spans an open side panel, so all of it drags.
  const width = () => Math.max(navEdge(), titleBarControlsEnd() + 8);

  return (
    // No bar: one 44px row floats over the top of the side panel,
    // which starts below it. The traffic lights (`trafficLightPosition`
    // x 16, y 24) centre about 22px down, as do the controls after them:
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
        {/* The side panel's toggle sits beside the window buttons. */}
        <Show when={navigationPanel.isMounted()}>
          <Button
            aria-label={toggleLabel()}
            tooltip={{
              content: toggleLabel(),
              hotkey: TOKENS.workspace.toggleNavigation,
            }}
            variant="ghost"
            size="icon-sm"
            data-title-bar-sidebar-toggle=""
            onClick={navigationPanel.toggle}
          >
            <QuewdPanelIcon class="size-[18px]" />
          </Button>
        </Show>
        {/* Back and Forward: at the navigation's edge line while it is
            open, beside the toggle once it closes; New joins them closed. */}
        <div
          ref={history}
          data-tauri-drag-region
          data-title-bar-history
          class="flex items-center gap-px"
          style={{ 'margin-left': `${historyOffset()}px` }}
        >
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
          {/* New starts a new chat, as the navigation's and phone menu's New;
              only while the side panel is closed. */}
          <Show when={newShown()}>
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
          </Show>
        </div>
      </div>
    </div>
  );
}

function newChat() {
  const manager = globalSplitManager();
  if (manager) startNewChat(manager);
}
