/**
 * The real Studio hub and tool pages in a stand-in split. The browser test
 * answers the Studio endpoints; nothing here reaches a server or a provider.
 */
import '@fontsource-variable/inter';
import '@app/index.css';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import {
  SplitLayoutContext,
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import type {
  SplitContent,
  SplitManager,
} from '@components/app/split-layout/layoutManager';
import { ToastRegion } from '@core/component/Toast/ToastRegion';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, Match, Switch } from 'solid-js';
import { render } from 'solid-js/web';
import {
  setLiveThemeMode,
  setThemeColorTokens,
} from '../../theme/signals/themeSignals';
import { quewdLightTheme } from '../../theme/themes/quewd-light';
import { normalizeThemeColorTokens } from '../../theme/utils/themeColorTokens';
import { themeCssVars } from '../../theme/utils/themeCssVars';
import { STUDIO_TOOL_IDS, type StudioToolId } from '../core/tools';
import { StudioHubPage } from '../views/studio-hub-page';
import { StudioToolPage } from '../views/studio-tool-page';

declare global {
  interface Window {
    studioOpened: SplitContent[];
  }
}

setLiveThemeMode(quewdLightTheme.mode);
setThemeColorTokens(
  normalizeThemeColorTokens(quewdLightTheme.colorTokens, quewdLightTheme.mode)
);
for (const [key, value] of Object.entries(themeCssVars(quewdLightTheme)))
  document.documentElement.style.setProperty(key, value);
document.documentElement.style.colorScheme = 'light';
document.documentElement.dataset.themeLight = 'true';

const start = new URLSearchParams(location.search).get('tool');
const startTool = STUDIO_TOOL_IDS.find((id) => id === start);

window.studioOpened = [];
const [shown, setShown] = createSignal<StudioToolId | undefined>(startTool);

// Opening a Studio page swaps this one split, as the app's split does.
setGlobalSplitManager({
  openWithSplit: (content: SplitContent) => {
    window.studioOpened.push(content);
    if (content.type === 'component' && content.id === 'studio') setShown();
    if (content.type === 'component' && content.id === 'studio-tool') {
      const tool = STUDIO_TOOL_IDS.find((id) => id === content.params?.tool);
      if (tool) setShown(tool);
    }
    return { status: 'opened', split: { id: 'studio-split' } };
  },
  preloadContent: () => {},
} as unknown as SplitManager);

const PANEL = {
  handle: {
    id: 'studio-split',
    content: () => ({ type: 'component', id: 'studio' }),
    displayName: () => '',
    setDisplayName: () => {},
    isFirst: () => true,
    isPopover: () => false,
  },
  isPanelActive: () => true,
  contentOffsetTop: () => 0,
  setContentOffsetTop: () => {},
  panelSize: { width: window.innerWidth, height: window.innerHeight },
  layoutRefs: {},
} as unknown as SplitPanelContextType;

const LAYOUT = { manager: {} as SplitManager };

render(
  () => (
    <QueryClientProvider client={queryClient}>
      <SplitLayoutContext.Provider value={LAYOUT}>
        <SplitPanelContext.Provider value={PANEL}>
          <div class="fixed inset-0 overflow-y-auto bg-panel text-ink">
            <Switch>
              <Match when={shown()}>
                {(tool) => <StudioToolPage tool={tool()} />}
              </Match>
              <Match when={!shown()}>
                <StudioHubPage />
              </Match>
            </Switch>
          </div>
          <ToastRegion />
        </SplitPanelContext.Provider>
      </SplitLayoutContext.Provider>
    </QueryClientProvider>
  ),
  document.getElementById('root')!
);
