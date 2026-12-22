import '@app/index.css';
import { MobileSettingsProvider } from '@app/features/settings/context/mobile-settings';
import { applyTheme } from '@app/features/theme/utils/themeUtils';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import {
  StaticMarkdown,
  StaticMarkdownContext,
} from '@core/component/LexicalMarkdown/component/core/StaticMarkdown';
import { initializeLexical } from '@core/component/LexicalMarkdown/init';
import { ChannelDirectoryProvider } from '@core/context/channels';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { QuickAccessContextProvider } from '@core/context/quickAccess/context';
import type { QuickAccessContextValue } from '@core/context/quickAccess/types';
import { UserContextProvider } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { EntityProvider } from '@entity';
import { staticChannelDirectory } from '@queries/channel/directory';
import { queryClient as client } from '@queries/client';
import { composeAgentContextPrompt } from '@quewd/lexical-core/utils/agent-context';
import { MemoryRouter, Route } from '@solidjs/router';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';
import { createChatUsage } from '../../usage/chat-usage';
import { ChatSessionInput } from '../components/ChatComposer';
import { UnifiedModelSelector } from '../model-selector';
import { seedAiUsage } from './usage-fixture';
import '../agents-view.css';

// People and files are not under test: an empty Quick Access source.
const QUICK_ACCESS: QuickAccessContextValue = {
  useList: (() => ({
    items: () => [],
    totalCount: () => 0,
    hasMore: () => false,
    isLoading: () => false,
    isLoadingMore: () => false,
    error: () => undefined,
    loadMore: async () => {},
  })) as QuickAccessContextValue['useList'],
  usesRecordSelection: () => false,
  usesSearchProjection: () => true,
  isLoading: () => false,
  refresh: () => {},
  getById: () => undefined,
  interactionForUser: () => undefined,
};

// Chips render through the decorators the app registers at startup.
initializeLexical();

const MODEL = 'claude-opus-5-5';
const MODEL_NAME = 'Claude Opus 5.5';

/** The prompt iQ is sent, with its private context node decoded to read. */
function readablePrompt(markdown: string) {
  const prompt = composeAgentContextPrompt({ promptMarkdown: markdown });
  return prompt.replace(
    /<m-agent-context>(.*?)<\/m-agent-context>/s,
    (_, json: string) => (JSON.parse(json) as { text: string }).text
  );
}

/**
 * iQ's session composer with the AI's tools: the person's own apps come from
 * the stubbed `/connectors` answer. Sent messages render as the thread does,
 * above the box, with the prompt iQ is sent beneath each.
 */
function Fixture() {
  const usage = createChatUsage();
  const [sent, setSent] = createSignal<string[]>([]);
  const selector = (
    <UnifiedModelSelector
      state={{
        model: MODEL,
        models: [{ id: MODEL, label: MODEL_NAME }],
        suggestedModels: [{ id: MODEL, label: MODEL_NAME }],
        speeds: ['standard'],
        speedValue: 'standard',
        onModel: () => {},
        onEffort: () => {},
        onSpeed: () => {},
      }}
    />
  );
  return (
    <main class="agents-scope flex min-h-screen flex-col justify-end gap-3 bg-page p-4 text-ink">
      <StaticMarkdownContext>
        <For each={sent()}>
          {(markdown) => (
            <div class="mx-auto w-full max-w-2xl space-y-2">
              <div
                data-testid="sent"
                class="ml-auto w-fit max-w-[85%] rounded-2xl bg-ink/5 px-4 py-2"
              >
                <StaticMarkdown markdown={markdown} />
              </div>
              <details data-testid="prompt" class="text-xs text-ink-muted">
                <summary>What iQ is sent</summary>
                <pre class="whitespace-pre-wrap break-words">
                  {readablePrompt(markdown)}
                </pre>
              </details>
            </div>
          )}
        </For>
      </StaticMarkdownContext>
      <div data-testid="composer-host" class="mx-auto w-full max-w-2xl">
        <ChatSessionInput
          onSend={(markdown) => setSent((all) => [...all, markdown])}
          onAttachFiles={() => {}}
          commands={() => []}
          modelName={MODEL_NAME}
          modelControl={
            <div class="flex min-w-0 items-center gap-1">
              {usage.meter()}
              <div class="min-w-0">{selector}</div>
            </div>
          }
        />
      </div>
    </main>
  );
}

document.documentElement.dataset.touchDevice = String(isTouchDevice());
// `?light` shows the light theme; otherwise the default dark one.
if (new URLSearchParams(location.search).has('light'))
  applyTheme('Quewd Light');
const root = document.getElementById('root');
if (!root) throw new Error('Fixture root missing');
client.setDefaultOptions({ queries: { retry: false } });
seedAiUsage(client, null);
render(
  () => (
    <QueryClientProvider client={client}>
      <AnalyticsContextProvider>
        <PosthogProvider>
          <EntityProvider>
            <UserContextProvider>
              <EmailLinksContextProvider>
                <ChannelDirectoryProvider
                  directory={staticChannelDirectory(() => [])}
                >
                  <QuickAccessContextProvider value={QUICK_ACCESS}>
                    <MobileSettingsProvider>
                      <MemoryRouter>
                        <Route path="*" component={Fixture} />
                      </MemoryRouter>
                    </MobileSettingsProvider>
                  </QuickAccessContextProvider>
                </ChannelDirectoryProvider>
              </EmailLinksContextProvider>
            </UserContextProvider>
          </EntityProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    </QueryClientProvider>
  ),
  root
);
