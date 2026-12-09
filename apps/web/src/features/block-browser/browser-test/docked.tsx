// The app shell's docked right panel beside a stand-in page, mounted exactly
// as the shell mounts it. `window.panelOpenedSplits` records what the panel opened
// beside itself.
import { CreateContextProvider } from '@app/features/command/context/create-context';
import { MobileSettingsProvider } from '@app/features/settings/context/mobile-settings';
import { applyTheme } from '@app/features/theme/utils/themeUtils';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import { rightPanel } from '@components/app/right-panel';
import type {
  SplitContent,
  SplitManager,
} from '@components/app/split-layout/layoutManager';
import { authKeys } from '@queries/auth/keys';
import { queryClient as client } from '@queries/client';
import { MemoryRouter, Route } from '@solidjs/router';
import { QueryClientProvider } from '@tanstack/solid-query';
import { render } from 'solid-js/web';
import { DockedBrowser } from '../views/DockedBrowser';
import '@fontsource-variable/inter';
import '../../../index.css';

applyTheme('Quewd Dark');

declare global {
  interface Window {
    panelOpenedSplits: SplitContent[];
  }
}
window.panelOpenedSplits = [];
setGlobalSplitManager({
  openWithSplit: (content: SplitContent) => {
    window.panelOpenedSplits.push(content);
    return { split: undefined };
  },
  activateSplit: () => {},
} as unknown as SplitManager);

localStorage.removeItem('quewd:right-panel:open');
rightPanel.open();

function Fixture() {
  return (
    <main class="flex h-dvh bg-page text-ink">
      <section class="flex min-w-0 flex-1 items-center justify-center text-ink-muted">
        Tasks
      </section>
      <DockedBrowser />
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
            <CreateContextProvider focusedPaneId={() => 'page'}>
              <MobileSettingsProvider>
                <MemoryRouter>
                  <Route path="*" component={Fixture} />
                </MemoryRouter>
              </MobileSettingsProvider>
            </CreateContextProvider>
          </PosthogProvider>
        </AnalyticsContextProvider>
      </QueryClientProvider>
    ),
    root
  );
