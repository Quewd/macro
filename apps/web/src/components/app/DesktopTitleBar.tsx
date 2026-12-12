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
import { splitAside } from '../view-shell/split-aside-registry';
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

/** How long the controls follow the navigation's edge after it opens or closes (its motion is 140ms). */
const NAV_MOTION_FOLLOW_MS = 400;

export function DesktopTitleBar(props: {
  /** The window to follow into full screen; the app's own by default. */
  fullscreen?: FullscreenSource;
}) {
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
        // The navigation's panel is what opens and closes (its width is
        // animated, the navigation inside keeps its own): follow its edge
        // line every frame. A closed navigation has no width: the page then
        // starts at the split's own edge.
        const edgeOf = (element: Element | null | undefined) =>
          element?.closest('[data-resize-panel]') ?? element;
        const measure = () => {
          const aside = edgeOf(navigation())?.getBoundingClientRect();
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
          const element = edgeOf(navigation()) ?? null;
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
        // Opening or closing animates the panel's width: measure every
        // frame until it settles, so the controls move with the line.
        let follower = 0;
        createEffect(
          on(
            () => firstAside()?.isCollapsed(),
            () => {
              cancelAnimationFrame(follower);
              const until = performance.now() + NAV_MOTION_FOLLOW_MS;
              const step = () => {
                measure();
                if (performance.now() < until)
                  follower = requestAnimationFrame(step);
              };
              follower = requestAnimationFrame(step);
            },
            { defer: true }
          )
        );
        onCleanup(() => {
          cancelAnimationFrame(frame);
          cancelAnimationFrame(follower);
          resize.disconnect();
          swaps.disconnect();
        });
      }
    )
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

  // New shows only while the side panel is closed (Eric: "SHOW ONLY WHEN
  // THE SIDE PANEL IS CLOSED"); a page with no panel keeps it.
  const newShown = () => {
    const aside = firstAside();
    return !aside?.canCollapse() || aside.isCollapsed();
  };

  // Back, Forward and New end at the open navigation's edge line and slide
  // back beside the toggle as it closes, frame by frame with the panel.
  let controls: HTMLDivElement | undefined;
  let history: HTMLDivElement | undefined;
  const [historyOffset, setHistoryOffset] = createSignal(0);
  createEffect(
    on(
      [navEdge, controlsStart, () => firstAside()?.canCollapse(), newShown],
      () => {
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
      }
    )
  );

  // Pages read where the controls end so their title starts past them.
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
