import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { paneGoBack } from '@components/app/split-layout/pane-back';
import { fireAndForget } from '@core/util/fireAndForget';
import { useQuipThreadQuery } from '@queries/quips/quips';
import { Button } from '@ui/components/Button';
import { For, Match, Show, Switch } from 'solid-js';
import { QuipCard } from '../components/quip-card';
import { QuipComposer } from '../components/quip-composer';
import { QuipsPage } from './quips-page';

export function ThreadView(props: { quipId: string }) {
  const panel = useSplitPanelOrThrow();
  const thread = useQuipThreadQuery(() => props.quipId);
  // A failed refresh keeps what is on screen, and a half-typed reply.
  const loaded = () => !thread.isPending && !thread.isLoadingError;
  const pages = () => (loaded() && thread.data ? thread.data.pages : []);
  // Replies by id, so a refresh keeps each card.
  const replies = () =>
    new Map(
      pages().flatMap((page) =>
        page.replies.map((entry) => [entry.id, entry] as const)
      )
    );
  const replyIds = () => [...replies().keys()];

  return (
    <QuipsPage title={t('quips.title')} back>
      <Switch>
        <Match when={thread.isLoadingError}>
          <p class="px-4 py-10 text-center text-ink-muted text-sm">
            {t('quips.notFoundQuip')}
          </p>
        </Match>
        <Match when={pages()[0]}>
          {(data) => (
            <>
              <Show when={data().parent}>
                {(parent) => <QuipCard quip={parent()} />}
              </Show>
              <QuipCard
                quip={data().quip}
                focused
                onDeleted={() => paneGoBack(panel.handle)}
              />
              <QuipComposer parentId={props.quipId} />
              <h2 class="px-4 pt-3 pb-1 font-semibold text-ink-muted text-sm">
                {t('quips.replies')}
              </h2>
              <For
                each={replyIds()}
                fallback={
                  <p class="px-4 py-6 text-center text-ink-muted text-sm">
                    {t('quips.noReplies')}
                  </p>
                }
              >
                {(id) => (
                  <Show when={replies().get(id)}>
                    {(entry) => <QuipCard quip={entry()} />}
                  </Show>
                )}
              </For>
              <Show when={thread.hasNextPage}>
                <div class="flex justify-center py-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={thread.isFetchingNextPage}
                    onClick={() =>
                      fireAndForget(thread.fetchNextPage(), 'thread-view')
                    }
                  >
                    {t('quips.showMore')}
                  </Button>
                </div>
              </Show>
            </>
          )}
        </Match>
      </Switch>
    </QuipsPage>
  );
}
