import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { paneGoBack } from '@components/app/split-layout/pane-back';
import { useQuipThreadQuery } from '@queries/quips/quips';
import { For, Match, Show, Switch } from 'solid-js';
import { QuipCard } from '../components/quip-card';
import { QuipComposer } from '../components/quip-composer';
import { QuipsPage } from './quips-page';

export function ThreadView(props: { quipId: string }) {
  const panel = useSplitPanelOrThrow();
  const thread = useQuipThreadQuery(() => props.quipId);
  // A failed refresh keeps what is on screen, and a half-typed reply.
  const loaded = () => !thread.isPending && !thread.isLoadingError;
  // Replies by id, so a refresh keeps each card.
  const replyIds = () =>
    loaded() && thread.data ? thread.data.replies.map((reply) => reply.id) : [];
  const reply = (id: string) =>
    thread.data?.replies.find((entry) => entry.id === id);

  return (
    <QuipsPage title={t('quips.title')} back>
      <Switch>
        <Match when={thread.isLoadingError}>
          <p class="px-4 py-10 text-center text-ink-muted text-sm">
            {t('quips.notFoundQuip')}
          </p>
        </Match>
        <Match when={loaded() && thread.data}>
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
                  <Show when={reply(id)}>
                    {(entry) => <QuipCard quip={entry()} />}
                  </Show>
                )}
              </For>
            </>
          )}
        </Match>
      </Switch>
    </QuipsPage>
  );
}
