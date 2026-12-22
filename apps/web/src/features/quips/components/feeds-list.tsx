import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import {
  useQuipsFeedsQuery,
  useSetFeedTopicMutation,
} from '@queries/quips/quips';
import type { SourceTopic } from '@queries/quips/types';
import { createSignal, For, Show } from 'solid-js';
import { match } from 'ts-pattern';

export const topicLabel = (topic: SourceTopic): string =>
  match(topic)
    .with('tech_ai', () => t('quips.topicTechAi'))
    .with('news', () => t('quips.topicNews'))
    .with('creators', () => t('quips.topicCreators'))
    .with('music', () => t('quips.topicMusic'))
    .with('politics', () => t('quips.topicPolitics'))
    .exhaustive();

/** The Feeds list: turn each topic of source feeds on or off. Hidden while feeds are switched off. */
export function FeedsList() {
  const feeds = useQuipsFeedsQuery();
  const set = useSetFeedTopicMutation();
  const [open, setOpen] = createSignal(false);
  const topics = () => (feeds.isSuccess ? feeds.data : []);
  return (
    <Show when={topics().length > 0}>
      <section
        data-testid="quips-feeds"
        class="border-edge-muted border-b px-4 py-2"
      >
        <button
          type="button"
          class="flex w-full items-center justify-between py-1 font-semibold text-ink text-sm"
          aria-expanded={open()}
          data-testid="quips-feeds-toggle"
          onClick={() => setOpen(!open())}
        >
          {t('quips.feeds')}
          <span class="text-ink-muted text-xs">{open() ? '−' : '+'}</span>
        </button>
        <Show when={open()}>
          <p class="pb-2 text-ink-muted text-xs">{t('quips.feedsAbout')}</p>
          <ul class="flex flex-col">
            <For each={topics()}>
              {(topic) => (
                <li class="flex items-center justify-between gap-3 py-1.5">
                  <span class="flex min-w-0 flex-col">
                    <span class="text-ink text-sm">
                      {topicLabel(topic.topic)}
                    </span>
                    <span class="text-ink-muted text-xs">
                      {t('quips.feedSources', { count: topic.sources })}
                    </span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={topic.enabled}
                    aria-label={topicLabel(topic.topic)}
                    data-testid={`quips-feed-${topic.topic}`}
                    disabled={set.isPending}
                    class={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
                      topic.enabled ? 'bg-accent' : 'bg-edge-muted'
                    }`}
                    onClick={() =>
                      set.mutate(
                        { topic: topic.topic, enabled: !topic.enabled },
                        {
                          onError: () =>
                            toast.failure(t('quips.actionFailed')),
                        }
                      )
                    }
                  >
                    <span
                      class={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${
                        topic.enabled ? 'left-[18px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}
