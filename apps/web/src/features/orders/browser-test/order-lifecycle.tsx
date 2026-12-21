// The real order page, task card and task order panel over a fake auth
// service the test routes (`?view=order&id=…` or `?view=task&id=…`).
import '@app/index.css';
import '@app/features/tasks-view/components/task-list/quew-card.css';
import { SoupEntityMenuOpenerProvider } from '@app/features/soup/SoupEntityContextMenu';
import { QuewCardLayout } from '@app/features/tasks-view/components/task-list/QuewCardLayout';
import { createMinuteClock } from '@app/features/tasks-view/components/task-list/QuewCardParts';
import type { TaskCardMediaDeps } from '@app/features/tasks-view/components/task-list/use-task-card-media';
import { createDateBucketBoundaries } from '@app/features/tasks-view/core/task-due-date';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import { Entity, type TaskEntityWithProperties } from '@entity';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import { TagSetsProvider } from '@property/tags/tag-sets-context';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { For } from 'solid-js';
import { render } from 'solid-js/web';
import { TaskOrderPanel } from '../components/order-on-task';
import { OrderPage } from '../views/order-page';

const params = new URLSearchParams(location.search);
const MEDIA_READS: TaskCardMediaDeps = {
  preview: (id) => () => ({ id, loading: false, accessible: false }),
  signedUrl: async () => undefined,
};
const EPOCH = new Date(0).toISOString();

function task(id: string, name: string): TaskEntityWithProperties {
  return {
    id,
    name,
    ownerId: 'macro|seller@example.test',
    type: 'document',
    fileType: 'md',
    subType: { type: 'task', is_completed: false },
    createdAt: EPOCH,
    updatedAt: EPOCH,
    properties: [
      {
        id: `status-${id}`,
        definition: {
          id: SYSTEM_PROPERTY_IDS.STATUS,
          display_name: 'Status',
          data_type: 'SELECT_STRING',
          is_metadata: false,
          is_multi_select: false,
          is_system: true,
          owner: { scope: 'system' },
          specific_entity_type: null,
          created_at: EPOCH,
          updated_at: EPOCH,
        },
        value: {
          type: 'SelectOption',
          value: [PROPERTY_OPTION_IDS.STATUS.NOT_STARTED],
        },
      },
    ],
  } as unknown as TaskEntityWithProperties;
}

function TaskView() {
  const now = createMinuteClock();
  const calendar = createDateBucketBoundaries(new Date(), 'UTC');
  const tasks = (params.get('ids') ?? '').split(',').filter(Boolean);
  return (
    <main class="mx-auto flex max-w-[640px] flex-col gap-4 p-4 text-ink">
      <div class="quew-card-list" role="grid" aria-label="Task cards">
        <For each={tasks}>
          {(id) => (
            <Entity.Root
              role="row"
              aria-label={id}
              entity={task(id, `Order task ${id}`)}
              class="soup-list-entity @container/entity relative group/narrow flex flex-col rounded-xl quew-card-row"
            >
              <QuewCardLayout
                entity={task(id, `Order task ${id}`)}
                calendar={() => calendar}
                now={now}
                mediaReads={MEDIA_READS}
                unread={false}
                isShared={false}
                hasNotifications={false}
                showHitSnippet={false}
                setSnippetContainerRef={() => {}}
                chars={0}
              />
            </Entity.Root>
          )}
        </For>
      </div>
      <For each={tasks}>
        {(id) => (
          <div role="region" aria-label={`Task page ${id}`}>
            <TaskOrderPanel taskId={id} />
          </div>
        )}
      </For>
    </main>
  );
}

function Fixture() {
  if (params.get('view') === 'task') return <TaskView />;
  // The split's panel, reduced to what the order page asks of it.
  const panel = {
    handle: {
      close: () => {},
      displayName: () => '',
      setDisplayName: () => {},
    },
    panelRef: () => null,
  } as unknown as SplitPanelContextType;
  return (
    <main class="h-screen w-full bg-panel text-ink">
      <SplitPanelContext.Provider value={panel}>
        <OrderPage id={params.get('id') ?? ''} paypal={null} />
      </SplitPanelContext.Provider>
    </main>
  );
}

render(
  () => (
    <QueryClientProvider client={queryClient}>
      <AnalyticsContextProvider>
        <PosthogProvider>
          <UserContextProvider>
            <EmailLinksContextProvider>
              <TagSetsProvider tagSets={() => []}>
                <SoupEntityMenuOpenerProvider value={{ open: () => {} }}>
                  <Fixture />
                </SoupEntityMenuOpenerProvider>
              </TagSetsProvider>
            </EmailLinksContextProvider>
          </UserContextProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    </QueryClientProvider>
  ),
  document.getElementById('root')!
);
