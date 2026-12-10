import '@fontsource-variable/inter';
import '../../../../index.css';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { macroDarkTheme } from '../../../../features/theme/themes/quewd-dark';
import { useAppSquishHandlers } from '../../useAppSquishHandlers';
import { FloatRegionHost } from '../float-regions/FloatRegionHost';
import { MobileDrawer } from '../MobileDrawer';
import { MenuAccountRow } from '../mobile-web-menu-account';
import { MobileWebMenuState } from '../mobile-web-menu-state';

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
      <Fixture />
    </QueryClientProvider>
  ),
  document.getElementById('root') as HTMLElement
);
