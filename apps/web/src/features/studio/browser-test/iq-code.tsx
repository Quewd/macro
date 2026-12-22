/**
 * iQ in code mode: the real ExecuteCode part and iQ's reply, next to the real
 * Studio Image page, in a stand-in split. iQ's program calls
 * `macro.images.generate` (POST /images/generate); the browser test plays the
 * server (mocked model): it files the image into Assets and records the
 * History row, and serves the program's saved record. Nothing here reaches a
 * server or an image provider.
 */
import '@fontsource-variable/inter';
import '@app/index.css';
import type { ToolUsePart } from '@app/features/block-agent/component/parts/shared';
import { TextPart } from '@app/features/block-agent/component/parts/TextPart';
import { ToolCallPart } from '@app/features/block-agent/component/parts/ToolCallPart';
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
    iqRun: (prompt: string) => Promise<void>;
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

const SOURCE = (prompt: string) => `const image = await macro.images.generate({
  prompt: ${JSON.stringify(prompt)},
  aspectRatio: 'widescreen',
});
return { markdown: image.markdown };`;

type Turn = {
  prompt: string;
  executionId: string;
  part: ToolUsePart;
  inFlight: boolean;
  reply?: string;
};

// A store, as the thread's own state is: the run updates its turn in place.
const [turns, setTurns] = createStore<Turn[]>([]);

const programPart = (
  executionId: string,
  source: string,
  status: 'running' | 'completed'
): ToolUsePart => ({
  kind: 'tool_use',
  id: `execute-${executionId}`,
  status,
  name: { kind: 'mcp', server: 'macro_internal', tool: 'ExecuteCode' },
  detail: {
    kind: 'other',
    acpKind: 'other',
    input: { execution_id: executionId, source },
    result:
      status === 'completed'
        ? { executionId, status: 'succeeded', result: null, error: null }
        : null,
    output: null,
    error: null,
  },
});

// iQ writes a program; the session runs it (the browser test plays the
// server, including /images/generate with a mocked model); the turn ends with
// iQ's reply showing the image.
window.iqRun = async (prompt: string) => {
  const index = turns.length;
  const executionId = `019a0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;
  const source = SOURCE(prompt);
  setTurns(index, {
    prompt,
    executionId,
    part: programPart(executionId, source, 'running'),
    inFlight: true,
  });
  const response = await fetch('/iq-fixture/run-program', {
    method: 'POST',
    body: JSON.stringify({ executionId, source, prompt }),
  });
  const { markdown } = (await response.json()) as { markdown: string };
  setTurns(index, {
    part: programPart(executionId, source, 'completed'),
    reply: `Here it is.\n\n${markdown}`,
    inFlight: false,
  });
};

function Thread() {
  return (
    <section
      data-testid="iq-thread"
      class="flex min-w-0 flex-none flex-col gap-4 border-edge-muted p-4 md:flex-1 md:overflow-y-auto md:border-r"
    >
      <div class="text-sm font-semibold text-ink">iQ (code mode)</div>
      <For each={turns}>
        {(turn, index) => (
          <div class="flex flex-col gap-2">
            <div class="self-end rounded-2xl bg-hover px-3 py-2 text-sm text-ink">
              {turn.prompt}
            </div>
            <ToolCallPart
              part={turn.part}
              context={{
                sessionId: 'iq-session',
                messageId: `turn-${index()}`,
                partIndex: 0,
                get inFlight() {
                  return turn.inFlight;
                },
                followedBy: () => false,
              }}
            />
            <Show when={turn.reply}>
              {(reply) => (
                <div data-testid="iq-reply">
                  <TextPart text={reply()} reply />
                </div>
              )}
            </Show>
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
