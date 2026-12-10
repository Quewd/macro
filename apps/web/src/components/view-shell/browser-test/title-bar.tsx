// Draws the macOS desktop chrome in a browser tab (dev only, see
// `hasOverlayTitleBar`). Set before anything reads it.
localStorage.setItem('quewd:preview-desktop-chrome', '1');

import '@app/index.css';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import { DesktopTitleBar } from '@components/app/DesktopTitleBar';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import type { SplitManager } from '@components/app/split-layout/layoutManager';
import { useHotkeyDOMScope } from '@core/hotkey/hotkeys';
import { Button } from '@ui';
import { For, Show } from 'solid-js';
import { render } from 'solid-js/web';
import desktopConfig from '../../../../tauri/desktop-cef/tauri.conf.json';
import { ViewShell } from '../ViewShell';
import { ViewSidebar } from '../ViewSidebar';

// The desktop app's window: the rail, the floating title bar and one split
// (Home with an open chat). `?aside=none` is a view with no navigation;
// `?aside=collapsed` starts with the navigation hidden.
const search = new URLSearchParams(window.location.search);
const asideMode = search.get('aside') ?? 'none';
if (asideMode === 'collapsed')
  localStorage.setItem('macro:pref:view-sidebar:collapsed:title-bar', 'true');
else localStorage.removeItem('macro:pref:view-sidebar:collapsed:title-bar');

setGlobalSplitManager({
  splits: () => [{ id: 'split-1' }],
  activeSplit: () => ({
    canGoBack: () => true,
    canGoForward: () => false,
    content: () => undefined,
  }),
  activeSplitId: () => 'split-1',
} as unknown as SplitManager);

/**
 * Where macOS draws the window buttons for the configured
 * `trafficLightPosition`, following tauri-runtime-cef's inset (see
 * desktop-traffic-lights.test.ts): 14pt-wide buttons from x, the red one
 * centred y + 2 down, 23pt apart as on macOS 26. Decorative only.
 */
function TrafficLights() {
  const position = desktopConfig.app.windows[0]!.trafficLightPosition;
  const centreY = position.y + 2;
  return (
    <div aria-hidden="true" class="pointer-events-none">
      <For each={['#ff5f57', '#febc2e', '#28c840']}>
        {(color, index) => (
          <div
            data-traffic-light
            class="absolute z-50 size-[13px] rounded-full"
            style={{
              left: `${position.x + 7 - 6.5 + index() * 23}px`,
              top: `${centreY - 6.5}px`,
              background: color,
            }}
          />
        )}
      </For>
    </div>
  );
}

function Rail() {
  return (
    <div
      data-ui="sidebar-rail"
      class="flex h-full w-14 shrink-0 flex-col items-center gap-1 bg-page px-2 pb-3"
      style={{ 'padding-top': `${Number(search.get('rail') ?? 44) + 8}px` }}
    >
      <For each={['Home', 'Quew', 'Explore', 'Messages']}>
        {(name) => (
          <div
            data-rail-item={name}
            class="size-10 rounded-[10px] bg-ink/8"
            title={name}
          />
        )}
      </For>
    </div>
  );
}

function Split() {
  const [attachHotkeys, hotkeyScope] = useHotkeyDOMScope('title-bar');
  const panel = {
    handle: {
      id: 'split-1',
      isFirst: () => true,
      isPopover: () => false,
    },
    isPanelActive: () => true,
    splitHotkeyScope: hotkeyScope,
  } as unknown as SplitPanelContextType;
  return (
    <SplitPanelContext.Provider value={panel}>
      <div
        ref={attachHotkeys}
        data-split-id="split-1"
        class="h-full min-w-0 flex-1 bg-panel text-ink"
      >
        <ViewShell.Root
          asidePreferenceKey={asideMode === 'none' ? undefined : 'title-bar'}
          aside={asideMode === 'none' ? false : { width: 280 }}
          main={{ preferredWidth: 640 }}
        >
          <Show when={asideMode !== 'none'}>
            <ViewShell.Aside>
              <ViewSidebar.Header>
                <ViewSidebar.Title>Home</ViewSidebar.Title>
              </ViewSidebar.Header>
            </ViewShell.Aside>
          </Show>
          <ViewShell.Main>
            <ViewShell.TopBar ownActions>
              <div data-title class="flex min-w-0 items-center gap-1 text-sm">
                <span>Home</span>
                <span class="text-ink-muted">›</span>
                <span class="truncate">Do not use any tools and</span>
              </div>
              <div class="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" aria-label="More">
                  ⋯
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Share">
                  ↑
                </Button>
              </div>
            </ViewShell.TopBar>
            <p class="p-6">Should I merge it now?</p>
          </ViewShell.Main>
        </ViewShell.Root>
      </div>
    </SplitPanelContext.Provider>
  );
}

render(
  () => (
    <div class="relative flex h-screen w-full bg-page text-ink">
      <DesktopTitleBar />
      <TrafficLights />
      <Rail />
      <Split />
    </div>
  ),
  document.getElementById('root')!
);
