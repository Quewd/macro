import '@fontsource-variable/inter';
import '../../../index.css';
import { setGlobalSplitManager } from '@app/signal/splitLayout';
import type { SplitPanelContextType } from '@components/app/split-layout/context';
import { SplitPanelContext } from '@components/app/split-layout/context';
import type {
  SplitContent,
  SplitManager,
} from '@components/app/split-layout/layoutManager';
import { ToastRegion } from '@core/component/Toast/ToastRegion';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { authKeys } from '@queries/auth/keys';
import { queryClient } from '@queries/client';
import { Route, Router } from '@solidjs/router';
import { QueryClientProvider } from '@tanstack/solid-query';
import { Layer } from '@ui/components/Layer';
import { createSignal, Match, Switch } from 'solid-js';
import { render } from 'solid-js/web';
import { quewdDarkTheme } from '../../theme/themes/quewd-dark';
import { themeCssVars } from '../../theme/utils/themeCssVars';
import { ClientPage } from '../views/client-page';
import { ClientsPage } from '../views/clients-page';
import { PortalPage } from '../views/portal-page';

// The app's own dark theme and touch switch, as the app entry sets them.
for (const [key, token] of Object.entries(themeCssVars(quewdDarkTheme)))
  document.documentElement.style.setProperty(key, token);
document.documentElement.style.colorScheme = 'dark';
document.documentElement.dataset.themeLight = 'false';
document.documentElement.dataset.touchDevice = String(isTouchDevice());

queryClient.setQueryData(authKeys.userInfo.queryKey, {
  id: 'macro|owner@example.com',
  email: 'owner@example.com',
  authenticated: true,
});

declare global {
  interface Window {
    /** Where the pages navigated: recorded, and a client opened in place. */
    clientsFixture: { opened: SplitContent[] };
  }
}
window.clientsFixture = { opened: [] };

// `?client=<id>` opens one client; `?portal=<token>` the public portal.
const search = new URLSearchParams(location.search);
const [clientId, setClientId] = createSignal(search.get('client'));
const portal = search.get('portal');

setGlobalSplitManager({
  activeSplitId: () => undefined,
  openWithSplit(content: SplitContent) {
    window.clientsFixture.opened.push(content);
    if (content.type === 'component' && content.id === 'client') {
      const id = content.params?.brandId;
      if (typeof id === 'string') setClientId(id);
    }
    return { status: 'unavailable' };
  },
} as SplitManager);

const [displayName, setDisplayName] = createSignal('');
const panel = {
  handle: {
    id: 'fixture-split',
    content: () => ({ type: 'component', id: 'clients' }),
    displayName,
    setDisplayName,
    isFirst: () => true,
    isPopover: () => false,
  },
  isPanelActive: () => true,
  mobileHeaderOwner: createSignal<symbol>(),
  titleFileMenuTrigger: () => undefined,
  layoutRefs: {},
} as unknown as SplitPanelContextType;

function Page() {
  return (
    <Switch
      fallback={
        <SplitPanelContext.Provider value={panel}>
          <div class="h-dvh bg-panel text-ink">
            <Switch fallback={<ClientsPage />}>
              <Match when={clientId()}>
                {(id) => <ClientPage brandId={id()} />}
              </Match>
            </Switch>
          </div>
        </SplitPanelContext.Provider>
      }
    >
      <Match when={portal}>{(token) => <PortalPage token={token()} />}</Match>
    </Switch>
  );
}

const root = document.getElementById('root');
if (root)
  render(
    () => (
      <QueryClientProvider client={queryClient}>
        <UserContextProvider>
          <EmailLinksContextProvider>
            <Layer>
              <Router>
                <Route path="*" component={Page} />
              </Router>
              <ToastRegion />
            </Layer>
          </EmailLinksContextProvider>
        </UserContextProvider>
      </QueryClientProvider>
    ),
    root
  );
