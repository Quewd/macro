// Two splits side by side, each starting on the new-split launcher. A split
// shows what the launcher replaced it with: an agent chat mounts the real
// new-conversation composer with the requested agent; anything else is named.
import { CreateContextProvider } from '@app/features/command/context/create-context';
import { MobileSettingsProvider } from '@app/features/settings/context/mobile-settings';
import { applyTheme } from '@app/features/theme/utils/themeUtils';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import type { SplitContent } from '@components/app/split-layout/layoutManager';
import { ChannelDirectoryProvider } from '@core/context/channels';
import { UserContextProvider } from '@core/context/user';
import { EntityProvider } from '@entity';
import { authKeys } from '@queries/auth/keys';
import { staticChannelDirectory } from '@queries/channel/directory';
import { queryClient as client } from '@queries/client';
import { MemoryRouter, Route } from '@solidjs/router';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, For, Match, Switch } from 'solid-js';
import { render } from 'solid-js/web';
import { NewChatPage } from '../../agents-view/views/NewChatPage';
import { newTabContent } from '../core/routes';
import { NewTabView } from '../views/NewTabView';
import { FIXTURE_ROSTER } from './stubs/agent-roster-source';
import '@fontsource-variable/inter';
import '../../../index.css';
import '../../agents-view/agents-view.css';

applyTheme('Quewd Dark');

declare global {
  interface Window {
    splitContents: Record<string, SplitContent>;
  }
}
window.splitContents = {};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

function Split(props: { id: string }) {
  const [content, setContent] = createSignal<SplitContent>(newTabContent());
  const panel = {
    handle: {
      id: props.id,
      replace: (options: { next: SplitContent }) => {
        window.splitContents[props.id] = options.next;
        setContent(options.next);
      },
      setDisplayName: () => {},
      close: () => {},
    },
    panelRef: () => null,
  } as unknown as SplitPanelContextType;
  const params = () => {
    const current = content();
    return current.type === 'component' ? (current.params ?? {}) : {};
  };
  return (
    <section
      aria-label={`Split ${props.id}`}
      data-split={props.id}
      class="flex min-w-0 flex-1 flex-col border-r border-edge-muted"
    >
      <SplitPanelContext.Provider value={panel}>
        <Switch fallback={<p role="status">Opened {content().type}</p>}>
          <Match
            when={content().type === 'component' && content().id === 'new-tab'}
          >
            <NewTabView />
          </Match>
          <Match
            when={content().type === 'component' && content().id === 'agents'}
          >
            <div class="agents-scope flex min-h-0 flex-1 flex-col justify-center p-4">
              <NewChatPage
                autoFocus={false}
                roster={FIXTURE_ROSTER}
                rosterLoading={false}
                mode={text(params().composerMode) === 'chat' ? 'chat' : 'code'}
                requestedAgent={{
                  agentId: text(params().composerAgentId),
                  request: text(params().agentPageRequest),
                }}
                onStart={() => {}}
                onOpenRoster={() => {}}
              />
            </div>
          </Match>
        </Switch>
      </SplitPanelContext.Provider>
    </section>
  );
}

function Fixture() {
  return (
    <main class="flex h-dvh bg-page text-ink">
      <For each={['left', 'right']}>{(id) => <Split id={id} />}</For>
    </main>
  );
}

client.setDefaultOptions({ queries: { retry: false } });
client.setQueryData(authKeys.userInfo.queryKey, {
  id: 'macro|viewer@example.com',
  email: 'viewer@example.com',
  authenticated: true,
});
const root = document.getElementById('root');
if (root)
  render(
    () => (
      <QueryClientProvider client={client}>
        <AnalyticsContextProvider>
          <PosthogProvider>
            <EntityProvider>
              <UserContextProvider>
                <ChannelDirectoryProvider
                  directory={staticChannelDirectory(() => [])}
                >
                  <CreateContextProvider focusedPaneId={() => 'left'}>
                    <MobileSettingsProvider>
                      <MemoryRouter>
                        <Route path="*" component={Fixture} />
                      </MemoryRouter>
                    </MobileSettingsProvider>
                  </CreateContextProvider>
                </ChannelDirectoryProvider>
              </UserContextProvider>
            </EntityProvider>
          </PosthogProvider>
        </AnalyticsContextProvider>
      </QueryClientProvider>
    ),
    root
  );
