import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { useQuipsFeedQuery } from '@queries/quips/quips';
import type { FeedTab } from '@queries/quips/types';
import { Button } from '@ui/components/Button';
import { createSignal, For } from 'solid-js';
import { QuipComposer } from '../components/quip-composer';
import { QuipList } from '../components/quip-list';
import { profileContent } from '../navigation';
import { QuipsPage } from './quips-page';

const TABS: readonly FeedTab[] = ['latest', 'following'];

export function FeedView() {
  const panel = useSplitPanelOrThrow();
  const [tab, setTab] = createSignal<FeedTab>('latest');
  const feed = useQuipsFeedQuery(tab);

  return (
    <QuipsPage
      title={t('quips.title')}
      action={
        <Button
          variant="ghost"
          size="sm"
          data-testid="quips-my-profile"
          onClick={() => panel.handle.replace({ next: profileContent('me') })}
        >
          {t('quips.myProfile')}
        </Button>
      }
    >
      <div role="tablist" class="flex border-edge border-b">
        <For each={TABS}>
          {(value) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab() === value}
              class={`flex-1 border-b-2 py-3 font-semibold text-sm ${
                tab() === value
                  ? 'border-accent text-ink'
                  : 'border-transparent text-ink-muted'
              }`}
              onClick={() => setTab(value)}
            >
              {value === 'latest' ? t('quips.latest') : t('quips.following')}
            </button>
          )}
        </For>
      </div>
      <QuipComposer />
      <QuipList
        query={feed}
        empty={
          tab() === 'latest' ? t('quips.emptyFeed') : t('quips.emptyFollowing')
        }
      />
    </QuipsPage>
  );
}
