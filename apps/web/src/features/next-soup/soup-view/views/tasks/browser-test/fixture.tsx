// The real soup task list header and rows (TaskListEntity) over synthetic
// tasks, in the soup view's own @container/u-list frame and ListLayoutProvider.
import '@app/index.css';
import { SoupEntityMenuOpenerProvider } from '@app/features/soup/SoupEntityContextMenu';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import type { TaskEntityWithProperties } from '@entity';
import { ListLayoutProvider } from '@entity/composed/list-entity/shared';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import { TagSetsProvider } from '@property/tags/tag-sets-context';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';
import { TaskListEntity } from '../TaskListEntity';
import { ResponsiveTaskListHeader } from '../TaskListHeader';

const EPOCH = new Date(0).toISOString();
const definition = (id: string, name: string, type: string) => ({
  id,
  display_name: name,
  data_type: type,
  is_metadata: false,
  is_multi_select: false,
  is_system: true,
  owner: { scope: 'system' },
  specific_entity_type: null,
  created_at: EPOCH,
  updated_at: EPOCH,
});
const S = PROPERTY_OPTION_IDS.STATUS;
const P = PROPERTY_OPTION_IDS.PRIORITY;

// Each task carries a stored Priority value: the list must still show none.
function task(id: number, name: string, status: string, priority: string) {
  return {
    id: `00000000-0000-0000-0000-0000000003${String(id).padStart(2, '0')}`,
    name,
    ownerId: 'macro|mara.lopez@example.test',
    type: 'document',
    fileType: 'md',
    subType: { type: 'task', is_completed: status === S.COMPLETED },
    createdAt: new Date(Date.now() - 48 * 3_600_000).toISOString(),
    updatedAt: new Date(Date.now() - id * 3_600_000).toISOString(),
    properties: [
      {
        id: `status-${id}`,
        definition: definition(
          SYSTEM_PROPERTY_IDS.STATUS,
          'Status',
          'SELECT_STRING'
        ),
        value: { type: 'SelectOption', value: [status] },
      },
      {
        id: `priority-${id}`,
        definition: definition(
          SYSTEM_PROPERTY_IDS.PRIORITY,
          'Priority',
          'SELECT_STRING'
        ),
        value: { type: 'SelectOption', value: [priority] },
      },
    ],
  } as unknown as TaskEntityWithProperties;
}

const TASKS = [
  task(1, 'Cut the promo to 30s', S.IN_PROGRESS, P.HIGH),
  task(2, 'Send v2 to the client', S.NOT_STARTED, P.URGENT),
  task(3, 'Pick music for the reel', S.NOT_STARTED, P.MEDIUM),
  task(4, 'Upload finals to Assets', S.COMPLETED, P.LOW),
];

function Fixture() {
  const [list, setList] = createSignal<HTMLElement>();
  return (
    <main class="h-screen w-full bg-panel text-ink">
      <div class="@container/u-list size-full unified-list-root flex flex-col relative">
        <div
          ref={setList}
          class="flex flex-col size-full"
          data-testid="soup-task-list"
        >
          <ListLayoutProvider ref={list}>
            <ResponsiveTaskListHeader class="shrink-0" />
            <For each={TASKS}>
              {(entity) => <TaskListEntity entity={entity} />}
            </For>
          </ListLayoutProvider>
        </div>
      </div>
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
