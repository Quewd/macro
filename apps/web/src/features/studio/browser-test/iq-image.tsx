/**
 * iQ's real tool card for an image, next to the real Studio Image page, in a
 * stand-in split. Asking iQ runs the image tool against the browser test,
 * which plays the server: it records the History row and answers the tool's
 * result. Nothing here reaches a server or an image provider.
 */
import '@fontsource-variable/inter';
import '@app/index.css';
import { MacroToolCall } from '@app/features/block-agent/component/parts/QuewdToolCall';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import {
  SplitLayoutContext,
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import type { SplitManager } from '@components/app/split-layout/layoutManager';
import { ToastRegion } from '@core/component/Toast/ToastRegion';
import { UserContextProvider } from '@core/context/user';
import { queryClient } from '@queries/client';
import type { ToolStatus } from '@service-agent-fold/generated/types';
import { QueryClientProvider } from '@tanstack/solid-query';
import { For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { render } from 'solid-js/web';
import {
  setLiveThemeMode,
  setThemeColorTokens,
} from '../../theme/signals/themeSignals';
import { quewdLightTheme } from '../../theme/themes/quewd-light';
import { normalizeThemeColorTokens } from '../../theme/utils/themeColorTokens';
import { themeCssVars } from '../../theme/utils/themeCssVars';
import { StudioToolPage } from '../views/studio-tool-page';

declare global {
  interface Window {
    iqAsk: (prompt: string) => Promise<void>;
    iqShowEarlier: (prompt: string, output: unknown) => void;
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

setGlobalSplitManager({
  openWithSplit: () => ({ status: 'opened', split: { id: 'iq-split' } }),
  preloadContent: () => {},
} as unknown as SplitManager);

const PANEL = {
  handle: {
    id: 'iq-split',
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

type Turn = {
  id: string;
  prompt: string;
  status: ToolStatus;
  input: { prompt: string; aspectRatio: string };
  output?: unknown;
};

// A store, as the thread's own state is: a finished call updates its turn in
// place, so the card stays mounted while the result arrives.
const [turns, setTurns] = createStore<Turn[]>([]);

const patch = (id: string, change: Partial<Turn>) =>
  setTurns((t) => t.id === id, change);

// iQ calls GenerateImage; the "server" (the browser test) runs the tool and
// answers its result, as the agent harness streams it.
window.iqAsk = async (prompt: string) => {
  const id = `call-${turns.length + 1}`;
  const input = { prompt, aspectRatio: 'widescreen' };
  setTurns(turns.length, { id, prompt, status: 'running', input });
  const response = await fetch('/iq-fixture/generate-image', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  patch(id, { status: 'completed', output: await response.json() });
};

// An earlier turn, as a reopened thread shows it: already finished.
window.iqShowEarlier = (prompt: string, output: unknown) => {
  const id = `call-${turns.length + 1}`;
  setTurns(turns.length, {
    id,
    prompt,
    status: 'completed',
    input: { prompt, aspectRatio: 'widescreen' },
    output,
  });
};

function Thread() {
  return (
    <section
      data-testid="iq-thread"
      class="flex min-w-0 flex-none flex-col gap-4 border-edge-muted p-4 md:flex-1 md:overflow-y-auto md:border-r"
    >
      <div class="text-sm font-semibold text-ink">iQ</div>
      <For each={turns}>
        {(turn, index) => (
          <div class="flex flex-col gap-2">
            <div class="self-end rounded-2xl bg-hover px-3 py-2 text-sm text-ink">
              {turn.prompt}
            </div>
            <MacroToolCall
              detail={{
                kind: 'macro',
                input: turn.input,
                output: turn.output ?? null,
                error: null,
              }}
              common={{
                id: turn.id,
                label: 'GenerateImage',
                status: turn.status,
                unsuccessful: false,
                stopped: false,
                trailing: undefined,
              }}
              grouped={false}
              context={{
                sessionId: 'iq-session',
                messageId: `turn-${index()}`,
                partIndex: 0,
                inFlight: turn.status === 'running',
                followedBy: () => false,
              }}
            />
          </div>
        )}
      </For>
      <Show when={turns.length === 0}>
        <div class="text-sm text-ink-muted">Ask iQ for a picture.</div>
      </Show>
    </section>
  );
}

render(
  () => (
    <QueryClientProvider client={queryClient}>
      <UserContextProvider>
        <SplitLayoutContext.Provider value={{ manager: {} as SplitManager }}>
          <SplitPanelContext.Provider value={PANEL}>
            <div class="fixed inset-0 flex flex-col overflow-y-auto bg-panel text-ink md:flex-row">
              <Thread />
              <section
                data-testid="studio"
                class="h-dvh min-w-0 flex-none md:h-auto md:flex-1"
              >
                <StudioToolPage tool="image" />
              </section>
            </div>
            <ToastRegion />
          </SplitPanelContext.Provider>
        </SplitLayoutContext.Provider>
      </UserContextProvider>
    </QueryClientProvider>
  ),
  document.getElementById('root')!
);
