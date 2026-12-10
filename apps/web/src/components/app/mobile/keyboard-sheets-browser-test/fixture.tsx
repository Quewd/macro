import '@fontsource-variable/inter';
import '../../../../index.css';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';
import { macroDarkTheme } from '../../../../features/theme/themes/quewd-dark';
import { useAppSquishHandlers } from '../../useAppSquishHandlers';
import { FloatRegionHost } from '../float-regions/FloatRegionHost';
import { MobileDrawer } from '../MobileDrawer';
import { MobilePageCreateButton } from '../MobilePageCreateButton';
import { MenuAccountRow } from '../mobile-web-menu-account';
import { MobileWebMenuState } from '../mobile-web-menu-state';
import { showPage } from './page-create-stubs';

for (const [token, value] of Object.entries(macroDarkTheme.colorTokens)) {
  document.documentElement.style.setProperty(`--color-${token}`, value);
}

/** A phone page: its float host, a bottom sheet with a field, and the menu. */
function Fixture() {
  useAppSquishHandlers();
  const [sheetOpen, setSheetOpen] = createSignal(false);
  return (
    <div class="relative h-dvh overflow-hidden bg-panel text-ink">
      <div class="flex flex-col gap-3 p-4">
        <button
          type="button"
          class="h-11 rounded-full bg-ink/10 px-4"
          onClick={() => MobileWebMenuState.setOpen(true)}
        >
          Open menu
        </button>
        <button
          type="button"
          class="h-11 rounded-full bg-ink/10 px-4"
          onClick={() => setSheetOpen(true)}
        >
          Rename
        </button>
        <div class="flex gap-2">
          <For each={['tasks', 'notifications', 'explore'] as const}>
            {(page) => (
              <button
                type="button"
                data-show-page={page}
                class="h-11 rounded-full bg-ink/10 px-4 capitalize"
                onClick={() => showPage(page)}
              >
                {page}
              </button>
            )}
          </For>
        </div>
      </div>
      <div
        data-page-create=""
        class="fixed right-4 bottom-[max(16px,var(--safe-bottom,0px))]"
      >
        <MobilePageCreateButton />
      </div>
      <FloatRegionHost navigationEdge="bottom" />
      <MobileDrawer open={sheetOpen()} onOpenChange={setSheetOpen}>
        <MobileDrawer.Portal>
          <MobileDrawer.Overlay />
          <MobileDrawer.Content aria-label="Rename" data-testid="sheet">
            <MobileDrawer.Handle />
            <div class="px-4">
              <input
                aria-label="Name"
                class="h-11 w-full rounded-xl bg-ink/8 px-3"
                value="Quarterly plan"
              />
            </div>
          </MobileDrawer.Content>
        </MobileDrawer.Portal>
      </MobileDrawer>
      <MobileDrawer
        side="left"
        open={MobileWebMenuState.open()}
        onOpenChange={MobileWebMenuState.setOpen}
      >
        <MobileDrawer.Portal mount={document.body}>
          <MobileDrawer.Overlay />
          <MobileDrawer.Content
            aria-label="Menu"
            opaque
            data-mobile-web-menu=""
            class="w-[min(384px,calc(100vw-48px))] border-r-0 bg-panel pt-(--safe-top) shadow-none"
          >
            <div class="flex h-14 shrink-0 items-center px-4.5 text-[17px] font-semibold">
              Quewd
            </div>
            <div class="min-h-0 flex-1" />
            <div class="shrink-0 px-3 pt-2 pb-[max(12px,var(--safe-bottom,0px))]">
              <MenuAccountRow
                userId="macro|alex@example.com"
                name="Alex Rivera"
                email="alex@example.com"
                onClick={() => {}}
              />
            </div>
          </MobileDrawer.Content>
        </MobileDrawer.Portal>
      </MobileDrawer>
    </div>
  );
}

render(
  () => (
    <QueryClientProvider client={queryClient}>
      <UserContextProvider>
        <EmailLinksContextProvider>
          <Fixture />
        </EmailLinksContextProvider>
      </UserContextProvider>
    </QueryClientProvider>
  ),
  document.getElementById('root') as HTMLElement
);
