import '@fontsource-variable/inter';
import '../../../index.css';
import { ChatComposer } from '@app/features/agents-view/components/ChatComposer';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import { ChannelDirectoryProvider } from '@core/context/channels';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { QuickAccessContextProvider } from '@core/context/quickAccess/context';
import type { QuickAccessContextValue } from '@core/context/quickAccess/types';
import { UserContextProvider } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { EntityProvider } from '@entity';
import { createAppChannelDirectory } from '@queries/channel/directory';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { quewdDarkTheme } from '../../theme/themes/quewd-dark';
import { quewdLightTheme } from '../../theme/themes/quewd-light';
import { themeCssVars } from '../../theme/utils/themeCssVars';

/** The real iQ composer (ChatComposer) on its own page, for the mic + Yap wave check. */
// `?theme=dark` shows the phone app's dark look.
const dark = new URLSearchParams(location.search).get('theme') === 'dark';
for (const [key, token] of Object.entries(
  themeCssVars(dark ? quewdDarkTheme : quewdLightTheme)
))
  document.documentElement.style.setProperty(key, token);
document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
document.documentElement.dataset.themeLight = String(!dark);
document.documentElement.dataset.touchDevice = String(isTouchDevice());

/** Nothing to mention: the check is the composer's end button, not the @ menu. */
const emptyList = {
  error: () => undefined,
  items: () => [],
  windowKey: () => undefined,
  totalCount: () => 0,
  hasMore: () => false,
  isLoading: () => false,
  isSearching: () => false,
  isLoadingMore: () => false,
  loadMore: async () => {},
  retry: async () => {},
};
const quickAccess = {
  useList: () => emptyList,
  usesRecordSelection: () => false,
  usesSearchProjection: () => false,
  isLoading: () => false,
  refresh: () => {},
  getById: () => undefined,
  interactionForUser: () => undefined,
} as unknown as QuickAccessContextValue;

function Page() {
  const [draft, setDraft] = createSignal('');
  const phone = isTouchDevice();
  return (
    <div class="mx-auto flex h-screen max-w-[760px] flex-col justify-end gap-3 p-4 text-ink">
      <ChatComposer
        draft={draft()}
        onDraftChange={setDraft}
        onSend={() => setDraft('')}
        selector={null}
        phoneLayout={phone}
        placeholder="Ask iQ anything"
      />
    </div>
  );
}

render(
  () => (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <AnalyticsContextProvider>
        <PosthogProvider>
          <EntityProvider>
            <UserContextProvider>
              <EmailLinksContextProvider>
                <ChannelDirectoryProvider
                  directory={createAppChannelDirectory()}
                >
                  <QuickAccessContextProvider value={quickAccess}>
                    <Page />
                  </QuickAccessContextProvider>
                </ChannelDirectoryProvider>
              </EmailLinksContextProvider>
            </UserContextProvider>
          </EntityProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    </QueryClientProvider>
  ),
  document.getElementById('root') as HTMLElement
);
