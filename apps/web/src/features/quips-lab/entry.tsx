import '../../index.css';
import '@fontsource-variable/inter';
import '@fontsource-variable/roboto-mono';
import { t } from '@app/lib/i18n';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import { UserContextProvider } from '@core/context/user';
import { quipsKeys } from '@queries/quips/keys';
import { useQuipsFeedQuery } from '@queries/quips/quips';
import type { FeedTopicState, QuipPage } from '@queries/quips/types';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { DEFAULT_LIGHT_THEME } from '@theme/constants';
import { applyTheme, resolveActiveThemeId } from '@theme/utils/themeUtils';
import { For } from 'solid-js';
import { render } from 'solid-js/web';
import { FeedsList } from '../quips/components/feeds-list';
import { QuipList } from '../quips/components/quip-list';

/**
 * The real Quips feed column with the server's answers filled in from
 * `public/quips-lab/feed.json`, which the Rust parsers write from saved real
 * feeds (`lab_feed_from_saved_feeds` in crates/quips). No backend, no sign-in.
 */
const TOPICS: FeedTopicState[] = [
  { topic: 'tech_ai', enabled: true, sources: 33, following: 33 },
  { topic: 'news', enabled: true, sources: 25, following: 25 },
  { topic: 'creators', enabled: true, sources: 23, following: 23 },
  { topic: 'music', enabled: true, sources: 15, following: 15 },
  { topic: 'politics', enabled: false, sources: 11, following: 0 },
];

function Lab() {
  const feed = useQuipsFeedQuery(() => 'latest');
  const panel = {
    isPanelActive: () => true,
    handle: { replace: () => undefined },
  } as unknown as SplitPanelContextType;
  return (
    <SplitPanelContext.Provider value={panel}>
      <div class="flex min-h-screen justify-center bg-surface">
        <div
          data-testid="quips-column"
          class="flex w-full max-w-[600px] flex-col border-edge-muted pb-24 sm:border-x"
        >
          <header class="border-edge-muted border-b px-4 py-3 font-bold text-ink text-lg">
            {t('quips.title')}
          </header>
          <div role="tablist" class="flex border-edge-muted border-b">
            <For each={['latest', 'following'] as const}>
              {(value) => (
                <span
                  role="tab"
                  aria-selected={value === 'latest'}
                  class={`flex-1 border-b-2 py-3 text-center font-semibold text-sm ${
                    value === 'latest'
                      ? 'border-accent text-ink'
                      : 'border-transparent text-ink-muted'
                  }`}
                >
                  {value === 'latest'
                    ? t('quips.latest')
                    : t('quips.following')}
                </span>
              )}
            </For>
          </div>
          <FeedsList />
          <QuipList query={feed} empty={t('quips.welcomeBody')} />
        </div>
      </div>
    </SplitPanelContext.Provider>
  );
}

async function start(root: HTMLElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: Number.POSITIVE_INFINITY, retry: false },
    },
  });
  const page = (await (await fetch('/quips-lab/feed.json')).json()) as QuipPage;
  client.setQueryData(quipsKeys.feed('latest').queryKey, {
    pages: [page],
    pageParams: [''],
  });
  client.setQueryData(quipsKeys.feeds.queryKey, TOPICS);
  render(
    () => (
      <QueryClientProvider client={client}>
        <UserContextProvider>
          <Lab />
        </UserContextProvider>
      </QueryClientProvider>
    ),
    root
  );
}

// Like the Billing Lab, this entry is absent from the production build and
// runs only on the local dev server.
if (import.meta.hot) {
  // `?theme=light` shows the light theme whatever the system's mode is.
  const light =
    new URLSearchParams(window.location.search).get('theme') === 'light';
  applyTheme(light ? DEFAULT_LIGHT_THEME : resolveActiveThemeId());
  const root = document.getElementById('root');
  if (root) void start(root);
}
