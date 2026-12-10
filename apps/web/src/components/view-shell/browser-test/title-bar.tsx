// Draws the macOS desktop chrome in a browser tab (dev only, see
// `hasOverlayTitleBar`). Set before anything reads it.
localStorage.setItem('quewd:preview-desktop-chrome', '1');

import '@app/index.css';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import { DesktopTitleBar } from '@components/app/DesktopTitleBar';
import { RightPanel, rightPanel } from '@components/app/right-panel';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import type { SplitManager } from '@components/app/split-layout/layoutManager';
import type { FullscreenSource } from '@components/app/window-fullscreen';
import { useHotkeyDOMScope } from '@core/hotkey/hotkeys';
import { Button } from '@ui';
import { createSignal, For, Show } from 'solid-js';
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

// `?splits=2` adds a second split of the same width; `swapSplits()` swaps
// their places without resizing either, as the split menu's Swap does.
const twoSplits = search.get('splits') === '2';
const [swapped, setSwapped] = createSignal(false);
declare global {
  interface Window {
    swapSplits: () => void;
  }
}
window.swapSplits = () => setSwapped((value) => !value);

// A stand-in for the app window: `setFullscreen` enters or leaves full
// screen, which hides the traffic lights, as macOS does.
const [fullscreen, setFullscreenState] = createSignal(false);
const resizeHandlers = new Set<() => void>();
declare global {
  interface Window {
    setFullscreen: (fullscreen: boolean) => void;
  }
}
window.setFullscreen = (next) => {
  setFullscreenState(next);
  for (const handler of resizeHandlers) handler();
};
const fakeWindow: FullscreenSource = {
  isFullscreen: () => Promise.resolve(fullscreen()),
  onResized: (handler) => {
    resizeHandlers.add(handler);
    return Promise.resolve(() => resizeHandlers.delete(handler));
  },
};
// The third panel open, as in the reference: its row shares the title row.
rightPanel.open();
const splitIds = () => {
  if (!twoSplits) return ['split-1'];
  return swapped() ? ['split-2', 'split-1'] : ['split-1', 'split-2'];
};

setGlobalSplitManager({
  splits: () => splitIds().map((id) => ({ id })),
  activeSplit: () => ({
    canGoBack: () => true,
    canGoForward: () => false,
    content: () => undefined,
  }),
  activeSplitId: () => 'split-1',
} as unknown as SplitManager);

/**
 * Where macOS draws the window buttons for the configured
 * `trafficLightPosition`, as measured on the real window (see
 * desktop-traffic-lights.test.ts): 13pt lights, the red one centred 6.5pt
 * right of x and 2.5pt above y, 23pt apart as on macOS 26. Decorative only.
 */
function TrafficLights() {
  const position = desktopConfig.app.windows[0]!.trafficLightPosition;
  const centreY = position.y - 2.5;
  return (
    <div aria-hidden="true" class="pointer-events-none">
      <For each={['#ff5f57', '#febc2e', '#28c840']}>
        {(color, index) => (
          <div
            data-traffic-light
            class="absolute z-50 size-[13px] rounded-full"
            style={{
              left: `${position.x + index() * 23}px`,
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

function Split(props: { id: string; title: string; aside: string }) {
  const [attachHotkeys, hotkeyScope] = useHotkeyDOMScope(props.id);
  const panel = {
    handle: {
      id: props.id,
      isFirst: () => splitIds()[0] === props.id,
      isPopover: () => false,
    },
    isPanelActive: () => true,
    splitHotkeyScope: hotkeyScope,
  } as unknown as SplitPanelContextType;
  return (
    <SplitPanelContext.Provider value={panel}>
      <div
        ref={attachHotkeys}
        data-split-id={props.id}
        class="h-full min-w-0 flex-1 basis-0 bg-panel text-ink"
        style={{ order: splitIds().indexOf(props.id) }}
      >
        <ViewShell.Root
          asidePreferenceKey={props.aside === 'none' ? undefined : 'title-bar'}
          aside={props.aside === 'none' ? false : { width: 280 }}
          main={{ preferredWidth: 640 }}
        >
          <Show when={props.aside !== 'none'}>
            <ViewShell.Aside>
              <ViewSidebar.Header>
                <ViewSidebar.Title>Home</ViewSidebar.Title>
              </ViewSidebar.Header>
            </ViewShell.Aside>
          </Show>
          <ViewShell.Main>
            <ViewShell.TopBar ownActions>
              <div
                data-title={props.id}
                class="flex min-w-0 items-center gap-1 text-sm"
              >
                <span>{props.title}</span>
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
      <DesktopTitleBar fullscreen={fakeWindow} />
      <Show when={!fullscreen()}>
        <TrafficLights />
      </Show>
      <Rail />
      <div class="flex h-full min-w-0 flex-1">
        <Split id="split-1" title="Home" aside={asideMode} />
        <Show when={twoSplits}>
          <Split id="split-2" title="Inbox" aside="none" />
        </Show>
      </div>
      <RightPanel header={<span class="text-sm">Outputs</span>}>
        <p class="p-3 text-sm">Create an output</p>
      </RightPanel>
    </div>
  ),
  document.getElementById('root')!
);
