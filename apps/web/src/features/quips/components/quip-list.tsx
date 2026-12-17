import { t } from '@app/lib/i18n';
import type { useQuipsFeedQuery } from '@queries/quips/quips';
import { Button } from '@ui/components/Button';
import { createMemo, For, Show } from 'solid-js';
import { QuipCard } from './quip-card';

/** Pages of quips with their loading, empty and failed states. */
export function QuipList(props: {
  query: ReturnType<typeof useQuipsFeedQuery>;
  empty: string;
  showReplyingTo?: boolean;
}) {
  // Kept by id so a refresh leaves a card's open confirm alone.
  const ids = createMemo(() =>
    !props.query.isPending && !props.query.isLoadingError
      ? props.query.data.pages.flatMap((page) =>
          page.quips.map((quip) => quip.id)
        )
      : []
  );
  const byId = createMemo(
    () =>
      new Map(
        !props.query.isPending && !props.query.isLoadingError
          ? props.query.data.pages.flatMap((page) =>
              page.quips.map((quip) => [quip.id, quip] as const)
            )
          : []
      )
  );

  return (
    <Show
      when={!props.query.isLoadingError}
      fallback={<QuipsFailed {...props} />}
    >
      <Show when={!props.query.isPending && !props.query.isLoadingError}>
        <For
          each={ids()}
          fallback={
            <p class="px-4 py-10 text-center text-ink-muted text-sm">
              {props.empty}
            </p>
          }
        >
          {(id) => (
            <Show when={byId().get(id)}>
              {(quip) => (
                <QuipCard quip={quip()} showReplyingTo={props.showReplyingTo} />
              )}
            </Show>
          )}
        </For>
        <Show when={props.query.hasNextPage}>
          <div class="flex justify-center py-3">
            <Button
              variant="ghost"
              size="sm"
              disabled={props.query.isFetchingNextPage}
              onClick={() => void props.query.fetchNextPage()}
            >
              {t('quips.showMore')}
            </Button>
          </div>
        </Show>
      </Show>
    </Show>
  );
}

function QuipsFailed(props: { query: ReturnType<typeof useQuipsFeedQuery> }) {
  return (
    <div class="flex flex-col items-center gap-2 py-10 text-ink-muted text-sm">
      <p>{t('quips.loadFailed')}</p>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => void props.query.refetch()}
      >
        {t('quips.retry')}
      </Button>
    </div>
  );
}
