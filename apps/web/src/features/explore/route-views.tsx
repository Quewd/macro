import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { SplitPanel } from '@components/app/split-panel';
import { For, onMount } from 'solid-js';

const PLACEHOLDER_TILES = Array.from({ length: 10 }, (_, index) => index);

/**
 * Explore: a full-width page shell. It shows a title and an empty grid only;
 * there is no data or behaviour behind it yet.
 */
export const ExploreRouteView = withAuth(() => {
  const panel = useSplitPanelOrThrow();
  onMount(() => panel.handle.setDisplayName(t('nav.explore')));
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div class="h-full min-h-0 overflow-y-auto bg-panel px-8 py-7 touch:pt-[calc(var(--safe-top,0px)+4rem)]">
          <h1 class="text-2xl font-semibold tracking-tight text-ink">
            {t('nav.explore')}
          </h1>
          <p class="mt-1 text-sm text-ink-subtle">Nothing here yet.</p>
          <div
            aria-hidden="true"
            class="mt-6 grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4"
          >
            <For each={PLACEHOLDER_TILES}>
              {() => (
                <div class="aspect-[4/5] rounded-3xl border border-border-tertiary bg-surface-2" />
              )}
            </For>
          </div>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
});
