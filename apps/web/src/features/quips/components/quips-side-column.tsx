import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import { useDiscoverQuery, useFollowMutation } from '@queries/quips/quips';
import type { PersonCard } from '@queries/quips/types';
import { Button } from '@ui/components/Button';
import { createSignal, For, Show } from 'solid-js';
import { shownHandle } from '../core/format';
import { setQuipsHomeView } from '../core/view-state';
import { profileContent, quipsFeedContent } from '../navigation';
import { AuthorAvatar } from './quip-avatar';

/** A search field that opens the results in the Quips column. */
export function QuipsSearchBox(props: { class?: string }) {
  const panel = useSplitPanelOrThrow();
  const [text, setText] = createSignal('');
  return (
    <form
      class={`relative ${props.class ?? ''}`}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const query = text().trim();
        if (query.length < 2) return;
        setQuipsHomeView(
          query.startsWith('#') && query.length > 1
            ? { kind: 'tag', tag: query.slice(1).toLowerCase() }
            : { kind: 'search', query }
        );
        panel.handle.replace({ next: quipsFeedContent() });
      }}
    >
      <SearchIcon class="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 size-4 text-ink-muted" />
      <input
        type="search"
        data-testid="quips-search"
        aria-label={t('quips.search')}
        placeholder={t('quips.search')}
        class="h-9 w-full rounded-full border border-edge bg-transparent pr-3 pl-9 text-base text-ink outline-none placeholder:text-ink-extra-muted focus:border-accent"
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
      />
    </form>
  );
}

export function PersonRow(props: { person: PersonCard }) {
  const panel = useSplitPanelOrThrow();
  const follow = useFollowMutation();
  return (
    <div class="flex items-center gap-2" data-testid="quips-person">
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-2 text-left"
        onClick={() =>
          panel.handle.replace({
            next: profileContent(props.person.author.handle),
          })
        }
      >
        <AuthorAvatar author={props.person.author} class="size-9 shrink-0" />
        <span class="min-w-0">
          <span class="block truncate font-semibold text-ink text-sm">
            {props.person.author.name}
          </span>
          <Show when={shownHandle(props.person.author.handle)}>
            {(handle) => (
              <span class="block truncate text-ink-muted text-xs">
                {handle()}
              </span>
            )}
          </Show>
        </span>
      </button>
      <Button
        size="sm"
        variant={props.person.followedByMe ? 'ghost' : 'accent'}
        aria-pressed={props.person.followedByMe}
        disabled={follow.isPending}
        onClick={() =>
          follow.mutate(
            {
              handle: props.person.author.handle,
              following: !props.person.followedByMe,
            },
            { onError: () => toast.failure(t('quips.actionFailed')) }
          )
        }
      >
        {props.person.followedByMe ? t('quips.unfollow') : t('quips.follow')}
      </Button>
    </div>
  );
}

/** Trending tags and people to follow. */
export function QuipsSideColumn() {
  const panel = useSplitPanelOrThrow();
  const discover = useDiscoverQuery();
  const data = () =>
    discover.isPending || discover.isLoadingError ? undefined : discover.data;
  return (
    <div class="flex flex-col gap-4">
      <QuipsSearchBox />
      <Show when={data()}>
        {(loaded) => (
          <>
            <section class="rounded-2xl border border-edge-muted p-4">
              <h2 class="mb-2 font-bold text-ink">{t('quips.trending')}</h2>
              <For
                each={loaded().trending}
                fallback={
                  <p class="text-ink-muted text-sm">{t('quips.noTrending')}</p>
                }
              >
                {(tag) => (
                  <button
                    type="button"
                    data-testid="quips-trending-tag"
                    class="flex w-full flex-col py-1.5 text-left hover:bg-hover"
                    onClick={() => {
                      setQuipsHomeView({ kind: 'tag', tag: tag.tag });
                      panel.handle.replace({ next: quipsFeedContent() });
                    }}
                  >
                    <span class="font-semibold text-ink text-sm">
                      #{tag.tag}
                    </span>
                    <span class="text-ink-muted text-xs">
                      {t('quips.tagCount', { count: tag.count })}
                    </span>
                  </button>
                )}
              </For>
            </section>
            <section class="rounded-2xl border border-edge-muted p-4">
              <h2 class="mb-3 font-bold text-ink">{t('quips.whoToFollow')}</h2>
              <div class="flex flex-col gap-3">
                <For
                  each={loaded().whoToFollow}
                  fallback={
                    <p class="text-ink-muted text-sm">
                      {t('quips.noSuggestions')}
                    </p>
                  }
                >
                  {(person) => <PersonRow person={person} />}
                </For>
              </div>
            </section>
          </>
        )}
      </Show>
    </div>
  );
}
