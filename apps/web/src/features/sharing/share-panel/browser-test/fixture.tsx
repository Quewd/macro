import '@fontsource-variable/inter';
import '../../../../index.css';
import { createNotificationSource } from '@app/features/notifications/notification-source';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import { GlobalAppStateProvider } from '@components/app/GlobalAppState';
import { Permissions } from '@core/component/SharePermissions';
import { ShareModal } from '@core/component/TopBar/ShareButton';
import { ChannelDirectoryProvider } from '@core/context/channels';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { QuickAccessContextProvider } from '@core/context/quickAccess/context';
import type {
  QuickAccessContextValue,
  QuickAccessList,
} from '@core/context/quickAccess/types';
import { UserContextProvider } from '@core/context/user';
import { createBlockOrchestrator } from '@core/orchestrator';
import { authKeys } from '@queries/auth/keys';
import { staticChannelDirectory } from '@queries/channel/directory';
import { queryClient } from '@queries/client';
import { MemoryRouter, Route } from '@solidjs/router';
import { QueryClientProvider } from '@tanstack/solid-query';
import { ImperativeDialogHost } from '@ui';
import { render } from 'solid-js/web';
import { macroDarkTheme } from '../../../theme/themes/quewd-dark';
import { OWNER } from './stand-ins/agent-session-share-permissions';

for (const [token, value] of Object.entries(macroDarkTheme.colorTokens)) {
  document.documentElement.style.setProperty(`--color-${token}`, value);
}
document.documentElement.dataset.theme = 'dark';
document.body.classList.add('bg-page', 'text-ink');

queryClient.setQueryData(authKeys.userInfo.queryKey, {
  id: OWNER,
  email: 'owner@example.com',
  authenticated: true,
});

const NOTHING_LISTED: QuickAccessList<never> = {
  items: () => [],
  totalCount: () => 0,
  hasMore: () => false,
  isLoading: () => false,
  isLoadingMore: () => false,
  error: () => undefined,
  loadMore: async () => {},
};

/** Nobody the viewer knows is listed, so the recipient picker starts empty. */
const QUICK_ACCESS: QuickAccessContextValue = {
  useList: () => NOTHING_LISTED,
  usesRecordSelection: () => false,
  usesSearchProjection: () => true,
  isLoading: () => false,
  refresh: () => {},
  getById: () => undefined,
  interactionForUser: () => undefined,
};

/** The real Share panel, on the real dark theme, with the sharing service stood in. */
function Page() {
  return (
    <>
      <ShareModal
        id="session-1"
        name="Fix the menu"
        owner={OWNER}
        itemType="agent_session"
        blockAlias="agent"
        userPermissions={Permissions.OWNER}
        open
        onOpenChange={() => {}}
      />
      <ImperativeDialogHost />
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Fixture root missing');
render(
  () => (
    <QueryClientProvider client={queryClient}>
      <AnalyticsContextProvider>
        <PosthogProvider>
          <UserContextProvider>
            <ChannelDirectoryProvider
              directory={staticChannelDirectory(() => [])}
            >
              <QuickAccessContextProvider value={QUICK_ACCESS}>
                <EmailLinksContextProvider>
                  <GlobalAppStateProvider
                    notificationSource={createNotificationSource(
                      undefined,
                      () => false
                    )}
                    blockOrchestrator={createBlockOrchestrator()}
                  >
                    <MemoryRouter>
                      <Route path="*" component={Page} />
                    </MemoryRouter>
                  </GlobalAppStateProvider>
                </EmailLinksContextProvider>
              </QuickAccessContextProvider>
            </ChannelDirectoryProvider>
          </UserContextProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    </QueryClientProvider>
  ),
  root
);
