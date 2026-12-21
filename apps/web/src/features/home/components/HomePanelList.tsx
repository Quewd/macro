import '@entity/composed/ListEntity.css';
import { GridContentRow } from '@app/components/list/GridContentRow';
import { t } from '@app/lib/i18n';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { StaticMarkdownContext } from '@core/component/LexicalMarkdown/component/core/StaticMarkdown';
import { loadedChannel, useChannelDirectory } from '@core/context/channels';
import { useUserId } from '@core/context/user';
import { createScrollTopFade } from '@core/util/createScrollTopFade';
import { fireAndForget } from '@core/util/fireAndForget';
import {
  type EntityData,
  ListEntityMetadataQueryProvider,
  ListLayoutProvider,
  type WithNotification,
} from '@entity';
import { getChannelThreadName } from '@entity/utils/channel-thread-name';
import { markRowNotificationsSeenOnOpen } from '@notifications/mark-row-seen';
import { Button } from '@ui';
import { createSignal, Match, Show, Switch } from 'solid-js';
import { Virtualizer } from 'virtua/solid';
import { openEntityInSplitFromUnifiedList } from '../../next-soup/utils';
import { qThreadId } from '../../q-assistant/primitives/q-thread';
import { normalizeHomeFacets } from '../persistence';
import { createHomePins } from '../primitives/home-pins';
import { createHomeSectionsLayout } from '../primitives/home-sections-layout';
import {
  type HomeDataSourceInput,
  useHomeDataSource,
} from '../queries/use-home-query';
import { HomeDateGroupHeader } from './HomeDateGroupHeader';
import { HomeListEntity } from './HomeListEntity';
import { HomeListSkeleton } from './HomeListSkeleton';
import {
  HomeRecentsMenu,
  HomeRowMenu,
  HomeSectionHeader,
  HomeViewAllRow,
} from './HomeSectionHeader';

const PANEL_STATE: HomeDataSourceInput = {
  tab: 'signal',
  search: '',
  groupBy: 'date',
  facets: normalizeHomeFacets(undefined),
};

/**
 * Pinned and Recents in the window's side panel on a page with no navigation
 * of its own. A row opens its item in the page's split.
 */
export function HomePanelList() {
  return (
    <ListEntityMetadataQueryProvider>
      <StaticMarkdownContext>
        <PanelList />
      </StaticMarkdownContext>
    </ListEntityMetadataQueryProvider>
  );
}

function PanelList() {
  const panel = useSplitPanelOrThrow();
  const userId = useUserId();
  const directory = useChannelDirectory();
  const notificationSource = useGlobalNotificationSource();
  const sections = createHomeSectionsLayout(userId);
  const pins = createHomePins();
  const source = useHomeDataSource(PANEL_STATE, {
    layout: sections.layout,
    pinOrder: pins.pinOrder,
    // The assistant's thread opens from its own row.
    hidden: (entity) => entity.id === qThreadId(userId()),
  });
  const [root, setRoot] = createSignal<HTMLDivElement>();
  const [viewport, setViewport] = createSignal<HTMLDivElement>();
  createScrollTopFade(viewport);

  const channelName = (entity: WithNotification<EntityData>) => {
    if (entity.type !== 'channel_thread') return undefined;
    const channel = loadedChannel(directory.lookup(entity.channelId));
    return getChannelThreadName(
      entity,
      channel ? { [channel.id]: channel } : {}
    );
  };
  const isOpen = (entity: EntityData) =>
    panel.handle.content().id === entity.id;
  const open = (
    entity: WithNotification<EntityData>,
    event: MouseEvent | KeyboardEvent
  ) => {
    markRowNotificationsSeenOnOpen(entity, notificationSource);
    fireAndForget(
      openEntityInSplitFromUnifiedList(entity, {
        splitHandle: panel.handle,
        openInNewSplit: event.shiftKey,
        referredFrom: 'home',
      }),
      'side-panel-recents'
    );
  };

  return (
    <div
      ref={setRoot}
      role="grid"
      aria-label={t('viewMenus.homeRecents')}
      aria-busy={source.isLoading()}
      class="soup-list flex size-full min-h-0 flex-col"
      data-side-panel-recents=""
    >
      <ListLayoutProvider ref={root}>
        <Switch>
          <Match when={source.isLoading()}>
            <GridContentRow>
              <HomeListSkeleton grouped />
            </GridContentRow>
          </Match>
          <Match when={source.error()}>
            <GridContentRow>
              <div class="flex flex-col items-center gap-3 p-4 text-sm text-ink-muted">
                <span>{t('drive.loadFailed')}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    fireAndForget(source.refresh(), 'side-panel-recents')
                  }
                >
                  {t('drive.tryAgain')}
                </Button>
              </div>
            </GridContentRow>
          </Match>
          <Match when={true}>
            <div
              ref={setViewport}
              class="scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-none pb-2"
            >
              <Virtualizer
                data={source.items()}
                scrollRef={viewport()}
                bufferSize={500}
                itemSize={36}
              >
                {(row, index) => (
                  <Switch>
                    <Match when={row.kind === 'group-header' ? row : undefined}>
                      {(group) => (
                        <HomeDateGroupHeader
                          row={group()}
                          isFirst={index() === 0}
                        />
                      )}
                    </Match>
                    <Match
                      when={row.kind === 'section-header' ? row : undefined}
                    >
                      {(section) => {
                        const id = () =>
                          section().sectionId === 'pinned'
                            ? 'pinned'
                            : 'recents';
                        return (
                          <HomeSectionHeader
                            row={section()}
                            isFirst={index() === 0}
                            open={sections.isOpen(id())}
                            onToggle={() => sections.toggle(id())}
                            actions={
                              <Show when={id() === 'recents'}>
                                <HomeRecentsMenu
                                  sortBy={sections.layout().sortBy}
                                  groupBy={sections.layout().groupBy}
                                  onSortBy={sections.setSortBy}
                                  onGroupBy={sections.setGroupBy}
                                />
                              </Show>
                            }
                          />
                        );
                      }}
                    </Match>
                    <Match when={row.kind === 'load-more'}>
                      <HomeViewAllRow
                        shown
                        onViewAll={() => {
                          sections.viewAll();
                          if (source.hasMore())
                            fireAndForget(
                              source.loadMore(),
                              'side-panel-recents'
                            );
                        }}
                      />
                    </Match>
                    <Match when={row.kind === 'entity' ? row : undefined}>
                      {(item) => (
                        <div role="row">
                          <div role="gridcell">
                            <HomeListEntity
                              compact
                              hideCheckbox
                              channelName={channelName(item().entity)}
                              timestamp={item().entity.sortTs}
                              entity={item().entity}
                              occurrenceKey={item().id}
                              highlighted={isOpen(item().entity)}
                              hoverAction={
                                <Show when={pins.canPin(item().entity)}>
                                  <HomeRowMenu
                                    pinned={pins.isPinned(item().entity)}
                                    onTogglePin={() =>
                                      fireAndForget(
                                        pins.toggle(item().entity),
                                        'side-panel-recents'
                                      )
                                    }
                                  />
                                </Show>
                              }
                              onClick={(event) => open(item().entity, event)}
                            />
                          </div>
                        </div>
                      )}
                    </Match>
                  </Switch>
                )}
              </Virtualizer>
            </div>
          </Match>
        </Switch>
      </ListLayoutProvider>
    </div>
  );
}
