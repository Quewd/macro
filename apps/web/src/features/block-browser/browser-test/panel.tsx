// The browser panel beside a stand-in chat, with no backend and no native
// browser: the native page is drawn as a plain block under the panel's rows,
// and `window.browserCalls` records what the panel asked of the shell.
import { CreateContextProvider } from '@app/features/command/context/create-context';
import { applyTheme } from '@app/features/theme/utils/themeUtils';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import { MemoryRouter, Route } from '@solidjs/router';
import { createSignal, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { BrowserView } from '../views/BrowserView';
import '@fontsource-variable/inter';
import '../../../index.css';

applyTheme('Quewd Dark');
const params = new URLSearchParams(location.search);

function Fixture() {
  const [open, setOpen] = createSignal(true);
  const panel = {
    handle: { close: () => setOpen(false), setDisplayName: () => {} },
    panelRef: () => null,
  } as unknown as SplitPanelContextType;
  return (
    <main class="flex h-dvh bg-page text-ink">
      <section class="flex min-w-0 flex-1 items-center justify-center text-ink-muted">
        Chat
      </section>
      <Show when={open()} fallback={<p role="status">Panel closed</p>}>
        <section
          aria-label="Browser panel"
          class="flex w-[55%] min-w-0 flex-col border-l border-edge-muted bg-surface"
        >
          <SplitPanelContext.Provider value={panel}>
            <BrowserView
              url={params.get('url') ?? undefined}
              docked={
                params.has('docked')
                  ? {
                      onClose: () => setOpen(false),
                      end: <span data-panel-toggle>toggle</span>,
                    }
                  : undefined
              }
            />
          </SplitPanelContext.Provider>
        </section>
      </Show>
    </main>
  );
}

const root = document.getElementById('root');
if (root)
  render(
    () => (
      <AnalyticsContextProvider>
        <PosthogProvider>
          <CreateContextProvider focusedPaneId={() => 'fixture-pane'}>
            <MemoryRouter>
              <Route path="*" component={Fixture} />
            </MemoryRouter>
          </CreateContextProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    ),
    root
  );
