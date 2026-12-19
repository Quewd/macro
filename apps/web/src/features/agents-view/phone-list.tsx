import { createListController } from '@app/components/list';
import { MobileListLayout } from '@app/components/view-shell/MobileListLayout';
import { toEntityActionListState } from '@app/features/next-soup/actions';
import { MaybeSoupEntityActionDrawerManager } from '@app/features/soup';
import EmptyStateAi from '@app/lib/design/empty-state-ai.svg';
import { t } from '@app/lib/i18n';
import { MobileWebTitle } from '@components/app/mobile/mobile-web-menu-parts';
import { unreadFilterFn } from '@entity/utils/filter';
import FolderPlusIcon from '@icon/system/regular/folder-simple-plus.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import StarIcon from '@icon/system/regular/star.svg';
import { isSessionArchived } from '@service-agent-harness/session-archive';
import { Button, EmptyStatePanel } from '@ui';
import {
  children,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  Show,
} from 'solid-js';
import { AgentBubble } from './components/agent-bubble/agent-bubble';
import { MoveToSectionButton } from './components/conversation-sections/move-menu';
import { ConversationSectionBlock } from './components/conversation-sections/section-block';
import { SectionMenu } from './components/conversation-sections/section-menu';
import { ConversationSkeleton } from './components/conversation-skeleton/conversation-skeleton';
import { PhoneListSection } from './components/phone-list-section';
import { SessionStatusGlyph } from './components/session-status-glyph/session-status-glyph';
import type { ConversationActions } from './context/conversation-actions';
import {
  type ConversationFilters,
  conversationFactsAt,
} from './core/conversation-filters';
import { sortConversations } from './core/conversation-list';
import type { AgentsMode } from './core/mode';
import {
  partitionPhoneConversations,
  startableCustomAgents,
} from './core/phone-list';
import type { AgentConversationEntity } from './core/recent-conversations';
import type { RosterAgent } from './core/roster';
import { createConversationList } from './primitives/conversation-list';
import { createConversationSectionsController } from './primitives/conversation-sections-controller';
import { useFavoriteConversationIdentities } from './primitives/favorite-conversations';
import {
  createWaitingOnYouClock,
  useLocalNotificationRead,
} from './primitives/session-nudges';
import { useConversationSections } from './queries/conversation-sections';
import { PhoneListHeader } from './views/mobile/phone-list-header';
import { ConversationContextMenu } from './views/shared/conversation-context-menu/conversation-context-menu';
import { PhoneConversationRow } from './views/shared/phone-conversation-row/phone-conversation-row';

/** The phone page title: Q is the assistant, and this is its conversations. */
const PAGE_TITLE = 'quewd';
/**
 * Waiting on you and Favorites show this many rows, then "Show all", so the
 * conversations below stay in reach (ChatGPT's and Claude's phone lists).
 */
export const PHONE_SECTION_LIMIT = 5;

/** The first rows of a capped phone section, or all of them once expanded. */
export function cappedRows<T>(rows: T[], expanded: boolean): T[] {
  return expanded ? rows : rows.slice(0, PHONE_SECTION_LIMIT);
}

export function PhoneAgentsList(props: {
  /** The signed-in user, whose nudge delay decides Waiting on you. */
  ownerId?: string;
  archived: boolean;
  conversations: AgentConversationEntity[];
  archivedRows: AgentConversationEntity[];
  archivedTotalCount: number;
  conversationTotalCount: number;
  roster: RosterAgent[];
  rosterLoading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  filters: ConversationFilters;
  onFilterChange: (
    category: keyof ConversationFilters,
    value:
      | 'chat'
      | 'code'
      | 'waiting'
      | 'working'
      | 'unread'
      | 'idle'
      | 'open'
      | 'draft'
      | 'merged'
      | 'closed'
      | 'none',
    selected: boolean
  ) => void;
  onClearFilters: () => void;
  showUnlistedRuns: boolean;
  onShowUnlistedRunsChange: (value: boolean) => void;
  modeForConversation: (row: AgentConversationEntity) => AgentsMode;
  loading: boolean;
  error: boolean;
  hasNextPage: boolean;
  loadingNextPage: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  onOpenConversation: (row: AgentConversationEntity, event: MouseEvent) => void;
  onSelectAgent: (agent: RosterAgent) => void;
  /** Absent where agents are invited from the teammates section instead. */
  onCreateAgent?: () => void;
  actions: ConversationActions;
  onFocusComposer: () => void;
  scrollTop?: number;
  onScrollTopChange?: (top: number) => void;
  /** The team's agent teammates, above the conversations. */
  teammates?: JSX.Element;
}) {
  const teammates = children(() => props.teammates);
  let scroller: HTMLDivElement | undefined;
  // The workspace owns offsets because management pages unmount this collection.
  createEffect(
    on(
      () => [props.archived, props.loading] as const,
      () => {
        if (scroller && !props.loading)
          scroller.scrollTop = props.scrollTop ?? 0;
      }
    )
  );
  const identities = useFavoriteConversationIdentities();
  const waitingClock = createWaitingOnYouClock(() => props.ownerId);
  const isRead = useLocalNotificationRead();
  const facts = (row: AgentConversationEntity) =>
    conversationFactsAt(
      row,
      props.modeForConversation(row),
      unreadFilterFn(row),
      waitingClock.now(),
      waitingClock.delayMs(),
      isRead
    );
  const listState = createConversationList({
    conversations: () => props.conversations,
    archived: () => props.archivedRows,
    filters: () => props.filters,
    sort: () => 'updated',
    factsOf: facts,
    hasNextPage: () => props.hasNextPage,
    loading: () => props.loading,
    loadingNextPage: () => props.loadingNextPage,
    error: () => props.error,
    onLoadMore: props.onLoadMore,
    fill: () => (props.archived ? 'archived' : 'conversations'),
  });
  const sections = createMemo(() =>
    partitionPhoneConversations(
      [...listState.waiting(), ...listState.conversations()],
      identities(),
      facts
    )
  );
  const userSections = useConversationSections();
  const sectionsCtl = createConversationSectionsController({
    sections: userSections,
    conversations: () => sections().conversations,
    allConversations: () => props.conversations,
    startNewChat: props.onFocusComposer,
  });
  const sectionsShown = () => !props.archived && !props.search;
  const [waitingExpanded, setWaitingExpanded] = createSignal(false);
  const [favoritesExpanded, setFavoritesExpanded] = createSignal(false);
  const showAll = (count: number, onClick: () => void) => (
    <Show when={count > PHONE_SECTION_LIMIT}>
      <button
        type="button"
        data-press-surface=""
        data-phone-section-show-all=""
        class="flex h-11 w-full shrink-0 items-center rounded-[10px] px-3 text-left text-sm font-medium text-ink-muted outline-none focus-visible:ring-2 focus-visible:ring-ink/50"
        onClick={onClick}
      >
        {t('agentWork.showAllRows', { count })}
      </button>
    </Show>
  );
  const exhausted = () => !props.hasNextPage && !props.loading && !props.error;
  const empty = () =>
    exhausted() &&
    !props.search &&
    (props.archived
      ? props.archivedTotalCount
      : props.conversationTotalCount) === 0;
  const visible = () =>
    props.archived
      ? listState.archived()
      : [
          ...sections().favorites,
          ...sections().waiting,
          ...sections().conversations,
        ];
  const controller = createListController({
    items: visible,
    getKey: (row) => row.id,
    isSelectable: () => false,
  });
  const list = toEntityActionListState({ controller, getEntity: (row) => row });
  const renderRows = (rows: AgentConversationEntity[], waiting = false) => (
    <For each={rows}>
      {(row) => (
        <div class="flex min-w-0 items-center">
          <div class="min-w-0 flex-1">
            <ConversationContextMenu conversation={row} list={list}>
              <PhoneConversationRow
                archived={
                  Boolean(props.search) &&
                  row.type === 'agent_session' &&
                  isSessionArchived(row)
                }
                conversation={row}
                search={props.search}
                mode={props.modeForConversation(row)}
                waiting={waiting}
                actions={props.actions}
                onOpen={(event) => props.onOpenConversation(row, event)}
              />
            </ConversationContextMenu>
          </div>
          <Show when={sectionsShown() && sectionsCtl.hasSections()}>
            <MoveToSectionButton
              name={row.name ?? ''}
              sections={sectionsCtl.sectionRecords()}
              current={sectionsCtl.sectionIdOf(row)}
              onMove={(section) => sectionsCtl.move(row, section)}
            />
          </Show>
        </div>
      )}
    </For>
  );
  const collectionTitle = () =>
    props.archived ? t('viewMenus.archived') : t('agentWork.conversations');
  const collectionCount = () => {
    if (!exhausted()) return undefined;
    return props.archived
      ? props.archivedTotalCount
      : props.conversationTotalCount;
  };
  const collectionRows = () => {
    if (props.archived) return listState.archived();
    if (props.search) return sortConversations(visible(), 'updated');
    return sectionsCtl.recent();
  };
  return (
    <div class="flex size-full min-h-0 flex-col">
      <MobileListLayout
        header={
          <div class="relative flex min-w-0 flex-col">
            {/* Q is the assistant's name; the page is its conversations. */}
            <MobileWebTitle hidden={Boolean(props.search)}>
              {props.archived ? t('viewMenus.archived') : PAGE_TITLE}
            </MobileWebTitle>
            <PhoneListHeader
              archived={props.archived}
              empty={empty()}
              search={props.search}
              onSearchChange={props.onSearchChange}
              filters={props.filters}
              onFilterChange={props.onFilterChange}
              onClearFilters={props.onClearFilters}
              showUnlistedRuns={props.showUnlistedRuns}
              onShowUnlistedRunsChange={props.onShowUnlistedRunsChange}
            />
          </div>
        }
      >
        <MaybeSoupEntityActionDrawerManager>
          {/* Reserve the floating islands once; section headings scroll with their rows. */}
          <div
            ref={scroller}
            data-agents-list-scroll
            class="min-h-0 flex-1 overflow-y-auto pt-(--mobile-content-inset-top)"
            onScroll={(event) => {
              props.onScrollTopChange?.(event.currentTarget.scrollTop);
              listState.loadMoreNearEnd(event.currentTarget);
            }}
          >
            <div class="flex min-h-full flex-col gap-5">
              <Show
                when={
                  !props.archived &&
                  !props.rosterLoading &&
                  !props.search &&
                  (props.onCreateAgent ||
                    startableCustomAgents(props.roster).length > 0)
                }
              >
                <div
                  role="group"
                  aria-label={t('nav.agents')}
                  class="scrollbar-hidden flex shrink-0 gap-2 overflow-x-auto overscroll-x-contain px-(--mobile-chrome-gutter) pt-2"
                >
                  <For each={startableCustomAgents(props.roster)}>
                    {(agent) => (
                      <AgentBubble
                        agent={agent}
                        onSelect={() => props.onSelectAgent(agent)}
                      />
                    )}
                  </For>
                  <Show when={props.onCreateAgent}>
                    {(create) => <AgentBubble onSelect={create()} />}
                  </Show>
                </div>
              </Show>
              <div class="flex min-h-0 flex-1 flex-col gap-3 px-3">
                <Show when={!props.archived}>{teammates()}</Show>
                <Show
                  when={
                    !props.archived &&
                    !props.search &&
                    sections().waiting.length > 0
                  }
                >
                  <PhoneListSection.Root
                    title={t('agentWork.waitingOnYou')}
                    card
                  >
                    <PhoneListSection.Heading
                      title={t('agentWork.waitingOnYou')}
                      count={sections().waiting.length}
                      icon={<SessionStatusGlyph state="waiting" />}
                      card
                    />
                    <PhoneListSection.Body>
                      {renderRows(
                        cappedRows(sections().waiting, waitingExpanded()),
                        true
                      )}
                      <Show when={!waitingExpanded()}>
                        {showAll(sections().waiting.length, () =>
                          setWaitingExpanded(true)
                        )}
                      </Show>
                    </PhoneListSection.Body>
                  </PhoneListSection.Root>
                </Show>
                <Show
                  when={
                    !props.archived &&
                    !props.search &&
                    sections().favorites.length > 0
                  }
                >
                  <PhoneListSection.Root title={t('agentWork.favorites')} card>
                    <PhoneListSection.Heading
                      title={t('agentWork.favorites')}
                      count={sections().favorites.length}
                      icon={<StarIcon class="size-3.5" />}
                      card
                    />
                    <PhoneListSection.Body>
                      {renderRows(
                        cappedRows(sections().favorites, favoritesExpanded())
                      )}
                      <Show when={!favoritesExpanded()}>
                        {showAll(sections().favorites.length, () =>
                          setFavoritesExpanded(true)
                        )}
                      </Show>
                    </PhoneListSection.Body>
                  </PhoneListSection.Root>
                </Show>
                <Show when={sectionsShown()}>
                  <div
                    class="flex flex-col gap-3 [--sidebar-action-inset:8px] [--sidebar-control-size:36px] [--sidebar-item-inset:12px] [--sidebar-row-height:44px]"
                    data-phone-sections=""
                  >
                    <For each={sectionsCtl.sections()}>
                      {(entry) => (
                        <div class="rounded-[20px] bg-surface-3 py-1">
                          <ConversationSectionBlock
                            phone
                            section={entry.section}
                            items={entry.items}
                            suggested={sectionsCtl.suggested()}
                            hasUnread={unreadFilterFn}
                            renderRow={(item) => renderRows([item])}
                            onOpenChange={(open) =>
                              sectionsCtl.setOpen(entry.section.id, open)
                            }
                            onNewChat={() => sectionsCtl.newChat(entry.section)}
                            onDropConversation={(identity) =>
                              sectionsCtl.moveByIdentity(
                                identity,
                                entry.section.id
                              )
                            }
                            onKeep={sectionsCtl.keep}
                            onUndo={sectionsCtl.undo}
                            menu={
                              <SectionMenu
                                name={entry.section.name}
                                sort={entry.section.sort}
                                canMarkRead={sectionsCtl.canMarkRead(
                                  entry.section
                                )}
                                canArchive={sectionsCtl.canArchive(
                                  entry.section
                                )}
                                onRename={() =>
                                  sectionsCtl.rename(entry.section)
                                }
                                onSort={(sort) =>
                                  sectionsCtl.setSort(entry.section.id, sort)
                                }
                                onMarkAllRead={() =>
                                  sectionsCtl.markAllRead(entry.section)
                                }
                                onArchive={() =>
                                  sectionsCtl.archiveAll(entry.section)
                                }
                                onNewSection={() => sectionsCtl.newSection()}
                                onRemove={() =>
                                  sectionsCtl.remove(entry.section.id)
                                }
                              />
                            }
                          />
                        </div>
                      )}
                    </For>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="self-start"
                      data-new-section=""
                      onClick={() => sectionsCtl.newSection()}
                    >
                      <FolderPlusIcon class="mr-1.5 size-4" />
                      {t('conversationSections.newSection')}
                    </Button>
                  </div>
                </Show>
                <PhoneListSection.Root title={collectionTitle()}>
                  <PhoneListSection.Heading
                    title={collectionTitle()}
                    count={collectionCount()}
                  />
                  <PhoneListSection.Body>
                    <Show
                      when={empty()}
                      fallback={
                        <>
                          {renderRows(collectionRows())}
                          <Show when={exhausted() && visible().length === 0}>
                            <p class="py-8 text-center text-sm text-ink-muted">
                              {props.search
                                ? t('agentWork.noSearchMatches', {
                                    query: props.search,
                                  })
                                : t('agentWork.noFilterMatches')}
                            </p>
                          </Show>
                          <Show when={props.loading || props.loadingNextPage}>
                            <ConversationSkeleton rows={3} />
                          </Show>
                          <Show when={props.error}>
                            <Button variant="ghost" onClick={props.onRetry}>
                              {t('agentWork.retryLoading')}
                            </Button>
                          </Show>
                          <Show
                            when={
                              props.hasNextPage &&
                              !props.loadingNextPage &&
                              !props.error
                            }
                          >
                            <Button variant="ghost" onClick={props.onLoadMore}>
                              {t('agentWork.loadMoreActivity')}
                            </Button>
                          </Show>
                        </>
                      }
                    >
                      <EmptyStatePanel
                        centered
                        graphic={EmptyStateAi}
                        title={
                          props.archived
                            ? t('agentWork.noArchivedConversationsTitle')
                            : t('agentWork.noConversationsYet')
                        }
                        primaryAction={
                          props.archived
                            ? undefined
                            : {
                                label: t('agentWork.startConversation'),
                                icon: PlusIcon,
                                onClick: props.onFocusComposer,
                              }
                        }
                        class="h-auto min-h-80 flex-1 overflow-visible [--mobile-content-inset-top:0px]"
                      />
                    </Show>
                  </PhoneListSection.Body>
                </PhoneListSection.Root>
              </div>
            </div>
          </div>
        </MaybeSoupEntityActionDrawerManager>
      </MobileListLayout>
    </div>
  );
}
