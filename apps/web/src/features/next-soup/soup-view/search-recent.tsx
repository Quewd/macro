import { ListSkeleton } from '@app/components/view-shell/ListSkeleton';
import { EntityIcon } from '@app/features/entity/extractors/entity-icon';
import type { EntityData } from '@app/features/entity/types/entity';
import {
  defineQueryFilters,
  soupInputFromQuery,
} from '@app/features/next-soup/filters/filter-store';
import { formatLocale, t } from '@app/lib/i18n';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { fireAndForget } from '@core/util/fireAndForget';
import { fetchGraphqlSoupPage } from '@queries/soup/graphql/fetch-page';
import { graphqlSoupEntity } from '@queries/soup/graphql/soup-entity';
import { soupKeys } from '@queries/soup/keys';
import { queryOptions, useQuery } from '@tanstack/solid-query';
import { For, Match, Show, Switch } from 'solid-js';
import { openEntityInSplitFromUnifiedList } from '../utils';

/** How many items Search lists before anything is typed. */
export const SEARCH_RECENT_LIMIT = 20;

/**
 * Everything the Home list holds (chats, agent sessions, documents, Quews,
 * channels, email), most recently updated first.
 */
const SEARCH_RECENT_INPUT = soupInputFromQuery(
  defineQueryFilters(
    { include: { includeAgentSessions: true } },
    // Left out of the filter means every one of a kind, as Recently viewed
    // reads them: channels, chats, documents, email, folders, companies.
    { skipTargets: ['chanf', 'cf', 'df', 'ef', 'pf', 'ccf'] }
  ),
  { limit: SEARCH_RECENT_LIMIT, sort: { method: 'UPDATED_AT' } }
);

/** Rows a person can open from the list: no calls, events or system rows. */
export function isOpenableRecent(entity: EntityData): boolean {
  return !(
    entity.type === 'call' ||
    entity.type === 'foreign' ||
    entity.type === 'channel_thread' ||
    entity.type === 'calendar_event' ||
    entity.type === 'harness' ||
    entity.type === 'team'
  );
}

async function fetchSearchRecent(): Promise<EntityData[]> {
  const page = await fetchGraphqlSoupPage(SEARCH_RECENT_INPUT, {
    requestPolicy: 'network-only',
  });
  return page.items
    .flatMap((record) => {
      const entity = graphqlSoupEntity(record);
      return entity ? [entity as EntityData] : [];
    })
    .filter(isOpenableRecent)
    .slice(0, SEARCH_RECENT_LIMIT);
}

function searchRecentQueryOptions() {
  return queryOptions({
    queryKey: soupKeys.recentlyViewed(SEARCH_RECENT_INPUT.initial).queryKey,
    queryFn: () => fetchSearchRecent(),
    staleTime: 60 * 1000,
  });
}

/** An unnamed row still says what it is: "Untitled task". */
export function searchRecentName(entity: EntityData): string {
  const name = 'name' in entity ? entity.name : undefined;
  if (typeof name === 'string' && name.trim()) return name;
  return t(untitledKey(entity));
}

// One key per kind, so each language words "Untitled X" its own way.
const UNTITLED_KEYS = {
  agent_session: 'searchResults.untitledAgentSession',
  calendar_event: 'searchResults.untitledCalendarEvent',
  call: 'searchResults.untitledCall',
  channel: 'searchResults.untitledChannel',
  channel_message: 'searchResults.untitledChannelMessage',
  channel_thread: 'searchResults.untitledChannelThread',
  chat: 'searchResults.untitledChat',
  crm_company: 'searchResults.untitledCrmCompany',
  crm_contact: 'searchResults.untitledCrmContact',
  database: 'searchResults.untitledDatabase',
  document: 'searchResults.untitledDocument',
  email: 'searchResults.untitledEmail',
  form: 'searchResults.untitledForm',
  initiative: 'searchResults.untitledInitiative',
  project: 'searchResults.untitledProject',
  routine: 'searchResults.untitledRoutine',
} as const;

function untitledKey(entity: EntityData) {
  if (
    entity.type === 'document' &&
    'subType' in entity &&
    entity.subType?.type === 'task'
  )
    return 'searchResults.untitledTask';
  return entity.type in UNTITLED_KEYS
    ? UNTITLED_KEYS[entity.type as keyof typeof UNTITLED_KEYS]
    : 'searchResults.untitledItem';
}

function entityUpdated(entity: EntityData): string | undefined {
  const value = 'updatedAt' in entity ? entity.updatedAt : undefined;
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat(formatLocale(), {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

/**
 * What Search shows before anything is typed: the 20 most recently updated
 * items, as ChatGPT's and Claude's search open on recent chats.
 */
export function SearchRecent(props: {
  /** Recent names itself in its page title; Search heads the list. */
  headed: boolean;
}) {
  const query = useQuery(() => searchRecentQueryOptions());
  const notificationSource = useGlobalNotificationSource();
  const open = (entity: EntityData, event: MouseEvent) =>
    fireAndForget(
      openEntityInSplitFromUnifiedList(entity, {
        openInNewSplit: event.shiftKey || event.metaKey,
        notificationSource,
        referredFrom: 'search',
      }),
      'search-recent-open'
    );

  return (
    <section
      class="flex min-h-0 w-full flex-col gap-1 overflow-auto px-3 py-3 touch:pt-(--mobile-content-inset-top)"
      aria-label={t('tasks.recentTitle')}
      data-search-recent=""
    >
      <Show when={props.headed}>
        <h2 class="px-2 pb-1 text-xs font-semibold text-ink-muted">
          {t('tasks.recentTitle')}
        </h2>
      </Show>
      <Switch>
        <Match when={query.isPending}>
          <div class="flex flex-col gap-4 px-2 py-2" aria-hidden="true">
            <ListSkeleton.Bar class="w-56" />
            <ListSkeleton.Bar class="w-72" />
            <ListSkeleton.Bar class="w-48" />
          </div>
        </Match>
        <Match when={query.isError && !query.data}>
          <p class="px-2 text-sm text-ink-muted">
            {t('tasks.recentLoadFailed')}
          </p>
        </Match>
        <Match when={(query.data ?? []).length === 0}>
          <p class="px-2 text-sm text-ink-muted">{t('tasks.recentEmpty')}</p>
        </Match>
        <Match when={true}>
          <ul class="flex flex-col">
            <For each={query.data}>
              {(entity) => (
                <li>
                  <button
                    type="button"
                    class="flex h-10 w-full min-w-0 items-center gap-3 rounded-lg px-2 text-left text-sm text-ink hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                    data-search-recent-row=""
                    onClick={(event) => open(entity, event)}
                  >
                    {/* A person's avatar icon fills its box: the box keeps it
                        icon-sized so the name keeps its room. */}
                    <span class="flex size-4 shrink-0 items-center justify-center">
                      <EntityIcon entity={entity} class="size-4 shrink-0" />
                    </span>
                    <span class="min-w-0 flex-1 truncate">
                      {searchRecentName(entity)}
                    </span>
                    <span class="shrink-0 text-xs text-ink-extra-muted">
                      {entityUpdated(entity)}
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Match>
      </Switch>
    </section>
  );
}
