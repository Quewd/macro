import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { fireAndForget } from '@core/util/fireAndForget';
import {
  useDiscoverQuery,
  useMarkNotificationsReadMutation,
  useQuipsFeedQuery,
  useQuipsNotificationsQuery,
  useQuipsProfileQuery,
  useQuipsReportsQuery,
  useQuipsSearchQuery,
  useQuipsUnreadQuery,
  useTagQuipsQuery,
} from '@queries/quips/quips';
import type {
  FeedTab,
  NotificationKind,
  QuipNotification,
  ReportEntry,
  SearchResults,
} from '@queries/quips/types';
import { Button } from '@ui/components/Button';
import { NotificationsIcon as BellIcon } from '@ui/icons';
import {
  createEffect,
  createSignal,
  For,
  Match,
  on,
  Show,
  Switch,
} from 'solid-js';
import { match } from 'ts-pattern';
import { FeedsList } from '../components/feeds-list';
import { AuthorAvatar } from '../components/quip-avatar';
import { QuipCard } from '../components/quip-card';
import { QuipComposer } from '../components/quip-composer';
import { QuipList } from '../components/quip-list';
import { PersonRow, QuipsSearchBox } from '../components/quips-side-column';
import { quipsHomeView, setQuipsHomeView } from '../core/view-state';
import { profileContent, quipContent } from '../navigation';
import { QuipsPage } from './quips-page';

const TABS: readonly FeedTab[] = ['latest', 'following'];

const notifyText = (kind: NotificationKind): string =>
  match(kind)
    .with('mention', () => t('quips.notifyMention'))
    .with('reply', () => t('quips.notifyReply'))
    .with('like', () => t('quips.notifyLike'))
    .with('repost', () => t('quips.notifyRepost'))
    .with('quote', () => t('quips.notifyQuote'))
    .with('follow', () => t('quips.notifyFollow'))
    .exhaustive();

export function FeedView() {
  const panel = useSplitPanelOrThrow();
  const unread = useQuipsUnreadQuery();
  const count = () => (unread.isSuccess ? unread.data.unread : 0);
  const view = quipsHomeView;
  const me = useQuipsProfileQuery(() => 'me');
  const official = () => me.isSuccess && me.data.official;
  const searchQuery = () => {
    const v = view();
    return v.kind === 'search' ? v.query : '';
  };
  const tagName = () => {
    const v = view();
    return v.kind === 'tag' ? v.tag : '';
  };

  return (
    <QuipsPage
      title={t('quips.title')}
      back={view().kind !== 'feed'}
      onBack={() => setQuipsHomeView({ kind: 'feed' })}
      action={
        <div class="flex items-center gap-1">
          <Show when={official()}>
            <Button
              variant="ghost"
              size="sm"
              data-testid="quips-reports"
              onClick={() =>
                setQuipsHomeView(
                  view().kind === 'reports'
                    ? { kind: 'feed' }
                    : { kind: 'reports' }
                )
              }
            >
              {t('quips.reports')}
            </Button>
          </Show>
          <Button
            variant="ghost"
            size="sm"
            class="relative"
            data-testid="quips-bell"
            aria-label={t('quips.notifications')}
            onClick={() =>
              setQuipsHomeView(
                view().kind === 'notifications'
                  ? { kind: 'feed' }
                  : { kind: 'notifications' }
              )
            }
          >
            <BellIcon class="size-4" />
            <Show when={count() > 0}>
              <span
                data-testid="quips-unread"
                class="-top-0.5 -right-0.5 absolute min-w-4 rounded-full bg-accent px-1 text-[10px] text-accent-contrast leading-4"
              >
                {count()}
              </span>
            </Show>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="quips-my-profile"
            onClick={() => panel.handle.replace({ next: profileContent('me') })}
          >
            {t('quips.myProfile')}
          </Button>
        </div>
      }
    >
      <Switch fallback={<Home />}>
        <Match when={view().kind === 'notifications'}>
          <Notifications />
        </Match>
        <Match when={view().kind === 'reports'}>
          <Reports />
        </Match>
        <Match when={view().kind === 'search'}>
          <Search query={searchQuery()} />
        </Match>
        <Match when={view().kind === 'tag'}>
          <Tag tag={tagName()} />
        </Match>
      </Switch>
    </QuipsPage>
  );
}

function Home() {
  const [tab, setTab] = createSignal<FeedTab>('latest');
  const feed = useQuipsFeedQuery(tab);
  return (
    <>
      <QuipsSearchBox class="border-edge-muted border-b px-4 py-2 @[860px]:hidden" />
      <div role="tablist" class="flex border-edge-muted border-b">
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
      <FeedsList />
      <QuipList
        query={feed}
        empty={<Welcome following={tab() === 'following'} />}
      />
    </>
  );
}

/** Greets someone whose feed is still empty. */
function Welcome(props: { following: boolean }) {
  const me = useQuipsProfileQuery(() => 'me');
  const discover = useDiscoverQuery();
  const people = () =>
    discover.isSuccess ? discover.data.whoToFollow.slice(0, 3) : [];
  return (
    <div data-testid="quips-welcome" class="flex flex-col gap-4 text-left">
      <div>
        <h2 class="font-bold text-ink text-lg">
          {t('quips.welcomeTitle', { name: me.isSuccess ? me.data.name : '' })}
        </h2>
        <p class="mt-1 text-ink-muted text-sm">
          {props.following ? t('quips.emptyFollowing') : t('quips.welcomeBody')}
        </p>
      </div>
      <Show when={people().length > 0}>
        <div class="flex flex-col gap-3">
          <h3 class="font-semibold text-ink text-sm">
            {t('quips.whoToFollow')}
          </h3>
          <For each={people()}>{(person) => <PersonRow person={person} />}</For>
        </div>
      </Show>
    </div>
  );
}

function Tag(props: { tag: string }) {
  const query = useTagQuipsQuery(() => props.tag);
  return (
    <>
      <h2 class="px-4 pt-3 font-bold text-ink text-lg">#{props.tag}</h2>
      <QuipList query={query} empty={t('quips.emptyTag')} />
    </>
  );
}

function Search(props: { query: string }) {
  const query = useQuipsSearchQuery(() => props.query);
  const pages = (): SearchResults[] =>
    query.isSuccess ? query.data.pages : [];
  const people = () => pages()[0]?.people ?? [];
  const quips = () => pages().flatMap((page) => page.quips.quips);
  return (
    <>
      <QuipsSearchBox class="border-edge-muted border-b px-4 py-2 @[860px]:hidden" />
      <h2 class="px-4 pt-3 font-bold text-ink text-lg">
        {t('quips.searchFor', { query: props.query })}
      </h2>
      <Show when={people().length > 0}>
        <section class="flex flex-col gap-3 border-edge-muted border-b px-4 py-3">
          <h3 class="font-semibold text-ink-muted text-sm">
            {t('quips.people')}
          </h3>
          <For each={people()}>{(person) => <PersonRow person={person} />}</For>
        </section>
      </Show>
      <For each={quips()}>{(quip) => <QuipCard quip={quip} />}</For>
      <Show
        when={query.isSuccess && people().length === 0 && quips().length === 0}
      >
        <p class="px-4 py-10 text-center text-ink-muted text-sm">
          {t('quips.noResults')}
        </p>
      </Show>
      <Show when={query.hasNextPage}>
        <div class="flex justify-center py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fireAndForget(query.fetchNextPage(), 'feed-view')}
          >
            {t('quips.showMore')}
          </Button>
        </div>
      </Show>
    </>
  );
}

function Reports() {
  const query = useQuipsReportsQuery(() => true);
  const items = (): ReportEntry[] => (query.isSuccess ? query.data : []);
  const panel = useSplitPanelOrThrow();
  return (
    <div data-testid="quips-reports-list">
      <For
        each={items()}
        fallback={
          <Show when={query.isSuccess}>
            <p class="px-4 py-10 text-center text-ink-muted text-sm">
              {t('quips.noReports')}
            </p>
          </Show>
        }
      >
        {(item) => (
          <div
            data-testid="quips-report"
            class="flex flex-col gap-1 border-edge-muted border-b px-4 py-3 text-sm"
          >
            <button
              type="button"
              class="text-left"
              onClick={() =>
                panel.handle.replace({ next: quipContent(item.quipId) })
              }
            >
              <span class="font-semibold text-ink">{item.author.name}</span>{' '}
              <span class="text-ink-muted">@{item.author.handle}</span>
              <p class="mt-1 whitespace-pre-wrap break-words text-ink">
                {item.body}
              </p>
            </button>
            <p class="text-ink-muted text-xs">
              {t('quips.reportedBy')} @{item.reporter.handle}:{' '}
              {item.reason || t('quips.reportNoReason')}
              <Show when={item.deleted}> · {t('quips.reportDeleted')}</Show>
            </p>
          </div>
        )}
      </For>
    </div>
  );
}

function Notifications() {
  const query = useQuipsNotificationsQuery();
  const mark = useMarkNotificationsReadMutation();
  const items = (): QuipNotification[] =>
    query.isSuccess ? query.data.pages.flatMap((p) => p.notifications) : [];
  // What was unread when the list opened stays highlighted while it is open.
  const [fresh, setFresh] = createSignal<string[]>([]);
  // Opening the list is what reads it.
  createEffect(
    on(
      () => query.isSuccess,
      (ok) => {
        if (!ok) return;
        setFresh(
          items()
            .filter((item) => !item.read)
            .map((item) => item.id)
        );
        mark.mutate(undefined);
      }
    )
  );
  return (
    <>
      <For
        each={items()}
        fallback={
          <Show when={query.isSuccess}>
            <p class="px-4 py-10 text-center text-ink-muted text-sm">
              {t('quips.noNotifications')}
            </p>
          </Show>
        }
      >
        {(item) => (
          <NotificationRow item={item} fresh={fresh().includes(item.id)} />
        )}
      </For>
      <Show when={query.hasNextPage}>
        <div class="flex justify-center py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fireAndForget(query.fetchNextPage(), 'feed-view')}
          >
            {t('quips.showMore')}
          </Button>
        </div>
      </Show>
    </>
  );
}

function NotificationRow(props: { item: QuipNotification; fresh: boolean }) {
  const panel = useSplitPanelOrThrow();
  const open = () =>
    props.item.quip
      ? panel.handle.replace({ next: quipContent(props.item.quip.id) })
      : panel.handle.replace({
          next: profileContent(props.item.actor.handle),
        });
  return (
    <button
      type="button"
      data-testid="quips-notification"
      class={`flex gap-3 border-edge-muted border-b px-4 py-3 text-left hover:bg-hover ${
        props.fresh ? 'bg-accent/5' : ''
      }`}
      onClick={open}
    >
      <AuthorAvatar author={props.item.actor} class="size-9 shrink-0" />
      <span class="min-w-0 text-sm">
        <span class="font-semibold text-ink">{props.item.actor.name}</span>{' '}
        <span class="text-ink-muted">{notifyText(props.item.kind)}</span>
        <Show when={props.item.quip}>
          {(quip) => (
            <span class="mt-0.5 block truncate text-ink-muted">
              {quip().body.replace(/​/g, '')}
            </span>
          )}
        </Show>
      </span>
    </button>
  );
}
