import { useQuewdItems } from '@app/features/quewd-data/queries';
import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { Button } from '@ui';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import { createMemo, For, Match, Switch } from 'solid-js';
import { clientContent } from '../client-navigation';
import { type ClientCard, clientCards } from '../core/clients-model';

function ClientTile(props: { client: ClientCard }) {
  const layout = useSplitLayout();
  return (
    <button
      type="button"
      onClick={() => layout.openWithSplit(clientContent(props.client.id))}
      class="flex h-28 flex-col justify-between rounded-2xl border border-edge-muted bg-panel p-5 text-left transition-colors not-touch:hover:border-accent"
      data-testid="client-card"
      data-client={props.client.id}
    >
      <span class="flex min-w-0 items-center gap-2">
        {/* The status dot is always the brand blue, never the client's own hue. */}
        <span class="size-2.5 shrink-0 rounded-full bg-accent" />
        <span class="truncate font-semibold text-base text-ink">
          {props.client.name}
        </span>
      </span>
      <span class="text-ink-muted text-sm">
        {t('clients.projects', { count: props.client.projectCount })}
      </span>
    </button>
  );
}

/** /app/clients: every client (brand), as legacy's card grid. */
export function ClientsPage() {
  useSplitDisplayName(() => t('clients.title'));
  const brands = useQuewdItems('brand');
  const projects = useQuewdItems('project');
  const ready = () => brands.ready() && projects.ready();
  const cards = createMemo(() =>
    ready() ? clientCards(brands.items(), projects.items()) : []
  );
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div
          class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 touch:pt-(--mobile-content-inset-top)"
          data-testid="clients-page"
        >
          <h1 class="font-semibold text-ink text-xl">{t('clients.title')}</h1>
          <Switch>
            <Match when={brands.error() || projects.error()}>
              <div role="alert" class="flex flex-col items-start gap-3">
                <p class="text-ink-muted text-sm">{t('clients.loadFailed')}</p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    brands.retry();
                    projects.retry();
                  }}
                >
                  {t('clients.retry')}
                </Button>
              </div>
            </Match>
            <Match when={!ready()}>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <For each={[0, 1, 2]}>
                  {() => (
                    <div class="skeleton-shimmer h-28 rounded-2xl bg-skeleton" />
                  )}
                </For>
              </div>
            </Match>
            <Match when={cards().length === 0}>
              <EmptyStatePanel
                title={t('clients.empty')}
                description={t('clients.emptyBody')}
              />
            </Match>
            <Match when={cards().length > 0}>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <For each={cards()}>
                  {(client) => <ClientTile client={client} />}
                </For>
              </div>
            </Match>
          </Switch>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
