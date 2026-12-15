import { t } from '@app/lib/i18n';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import { useQuery } from '@tanstack/solid-query';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import { createMemo, Match, Switch } from 'solid-js';
import {
  desktopPrompter,
  displaysQueryOptions,
} from '../queries/desktop-bridge';
import { useOrderScripts } from '../queries/scripts';
import { TeleprompterView } from './teleprompter-view';

/** /app/teleprompter, for its owner; the server refuses everyone else. */
export function TeleprompterPage() {
  useSplitDisplayName(() => t('teleprompter.title'));
  const userId = useUserId();
  const orders = useOrderScripts();
  const displays = useQuery(displaysQueryOptions);
  const displayList = () =>
    displays.isPending ? undefined : (displays.data ?? undefined);
  // Keeps one bridge while the list of displays changes.
  const isDesktop = createMemo(() => displayList() !== undefined);
  const desktop = createMemo(() =>
    isDesktop() ? desktopPrompter(() => displayList() ?? []) : undefined
  );
  const ready = () => {
    const id = userId();
    const scripts = orders.scripts();
    // `isLoading` is false in a browser, where the query never runs.
    return id && scripts && !displays.isLoading ? { id, scripts } : undefined;
  };
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <Switch
          fallback={
            <div class="p-6">
              <div class="skeleton-shimmer aspect-video w-full max-w-4xl rounded-xl bg-skeleton" />
            </div>
          }
        >
          <Match when={ready()}>
            {(page) => (
              <TeleprompterView
                userId={page().id}
                orders={page().scripts}
                desktop={desktop()}
              />
            )}
          </Match>
          <Match when={orders.refused()}>
            <EmptyStatePanel centered title={t('teleprompter.unavailable')} />
          </Match>
          <Match when={!orders.loading()}>
            <EmptyStatePanel
              centered
              title={t('teleprompter.loadFailed')}
              primaryAction={{
                label: t('teleprompter.retry'),
                onClick: () =>
                  fireAndForget(orders.retry(), 'teleprompter-retry'),
              }}
            />
          </Match>
        </Switch>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
