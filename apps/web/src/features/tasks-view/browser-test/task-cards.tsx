// The real task card (QuewCardLayout) over synthetic tasks, under the real
// due-window headings. The page clock is fixed by the test.
import '@app/index.css';
import '../components/task-list/quew-card.css';
import { TaskPageHeadView } from '@app/features/block-md/component/TaskPageHead';
import { SoupEntityMenuOpenerProvider } from '@app/features/soup/SoupEntityContextMenu';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import { SwipableRowProvider } from '@components/app/mobile/SwipableRow';
import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import { Entity, MaybeEntityRow, type TaskEntityWithProperties } from '@entity';
import { soupPropertyToProperty } from '@entity/extractors-property/property-helpers';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import { TagSetsProvider } from '@property/tags/tag-sets-context';
import { queryClient } from '@queries/client';
import type { SoupProperty } from '@service-storage/generated/schemas/soupProperty';
import { QueryClientProvider } from '@tanstack/solid-query';
import { For } from 'solid-js';
import { render } from 'solid-js/web';
import {
  QUEW_CARD_SWIPE_SURFACE,
  QuewCardLayout,
} from '../components/task-list/QuewCardLayout';
import { createMinuteClock } from '../components/task-list/QuewCardParts';
import { TaskGroupHeader } from '../components/task-list/TaskGroupHeader';
import type { TaskCardMediaDeps } from '../components/task-list/use-task-card-media';
import { createDateBucketBoundaries } from '../core/task-due-date';

const HOUR = 3_600_000;
const NOW = Date.now();
const EPOCH = new Date(0).toISOString();
const calendar = createDateBucketBoundaries(new Date(NOW), 'UTC');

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
function task(
  id: number,
  name: string,
  status: string,
  due?: number,
  who = 'mara.lopez',
  // false: no one assigned; the card names the creator (`who`).
  assigned = true
): TaskEntityWithProperties {
  const person = `macro|${who}@example.test`;
  const properties = [
    {
      id: `assignees-${id}`,
      definition: {
        ...definition(SYSTEM_PROPERTY_IDS.ASSIGNEES, 'Assignees', 'ENTITY'),
        is_multi_select: true,
        specific_entity_type: 'USER',
      },
      value: {
        type: 'EntityReference',
        value: assigned ? [{ entity_type: 'USER', entity_id: person }] : [],
      },
    },
    {
      id: `status-${id}`,
      definition: definition(
        SYSTEM_PROPERTY_IDS.STATUS,
        'Status',
        'SELECT_STRING'
      ),
      value: { type: 'SelectOption', value: [status] },
    },
    ...(due === undefined
      ? []
      : [
          {
            id: `due-${id}`,
            definition: definition(
              SYSTEM_PROPERTY_IDS.DUE_DATE,
              'Due Date',
              'DATE'
            ),
            value: {
              type: 'Date',
              value: new Date(due).toISOString(),
              has_time: true,
            },
          },
        ]),
  ] as unknown as SoupProperty[];
  return {
    id: `00000000-0000-0000-0000-0000000002${String(id).padStart(2, '0')}`,
    name,
    ownerId: person,
    type: 'document',
    fileType: 'md',
    subType: { type: 'task', is_completed: status === S.COMPLETED },
    createdAt: new Date(NOW - 48 * HOUR).toISOString(),
    // Completed work was last changed when it was completed (2 hours ago).
    updatedAt:
      status === S.COMPLETED
        ? new Date(NOW - 2 * HOUR).toISOString()
        : undefined,
    properties,
  } as unknown as TaskEntityWithProperties;
}

/** The task's linked files (Relevant Docs), in link order. */
function withLinks(
  entity: TaskEntityWithProperties,
  files: string[]
): TaskEntityWithProperties {
  const linked = {
    id: `links-${entity.id}`,
    definition: {
      ...definition(
        SYSTEM_PROPERTY_IDS.RELEVANT_DOCUMENTS,
        'Relevant Docs',
        'ENTITY'
      ),
      is_multi_select: true,
      specific_entity_type: 'DOCUMENT',
    },
    value: {
      type: 'EntityReference',
      value: files.map((id) => ({ entity_type: 'DOCUMENT', entity_id: id })),
    },
  } as unknown as SoupProperty;
  return { ...entity, properties: [...(entity.properties ?? []), linked] };
}

const GROUPS: {
  id: string;
  label: string;
  tasks: TaskEntityWithProperties[];
}[] = [
  {
    id: 'overdue',
    label: 'Overdue',
    tasks: [
      task(
        1,
        'Fix captions on reel 4',
        S.IN_PROGRESS,
        NOW - 5.5 * HOUR,
        'ari.chen'
      ),
    ],
  },
  {
    id: 'next_24_hours',
    label: 'Due in the next 24 hours',
    tasks: [
      // Its linked picture is gone: the card keeps its clock.
      withLinks(
        task(
          2,
          'Color pass on product demo',
          S.NOT_STARTED,
          NOW + 5 * HOUR,
          'jon.reyes'
        ),
        ['file-gone']
      ),
      // A PDF first, then the still: the card shows the first picture.
      withLinks(
        task(3, 'Thumbnail set for launch', S.IN_REVIEW, NOW + 20 * HOUR),
        ['file-brief', 'file-still']
      ),
    ],
  },
  {
    id: 'next_2_5_days',
    label: 'Due in the next 2\u20135 days',
    tasks: [
      task(4, 'Cut 30s UGC ad, v2', S.IN_PROGRESS, NOW + 47.5 * HOUR),
      task(9, 'Brand intro, final cut', S.COMPLETED, NOW + 30 * HOUR),
      // A linked video: the card shows its first frame.
      withLinks(
        task(10, 'Launch teaser, first cut', S.IN_PROGRESS, NOW + 60 * HOUR),
        ['file-teaser']
      ),
    ],
  },
  {
    id: 'no_due_date',
    label: 'No due date',
    tasks: [
      task(5, 'How we use tasks at Quewd', S.NOT_STARTED),
      task(6, 'Intro to tasks', S.NOT_STARTED, undefined, 'sam.ortiz', false),
      // An order still missing its requirements (awaitingRequirements).
      task(11, 'Logo reveal order', S.NOT_STARTED, undefined, 'lee.park'),
    ],
  },
];

// A still of the task's media (legacy generationThumbnailUrl): a small
// picture made here so the fixture needs no network or binary file.
const STILL = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="136" height="136" viewBox="0 0 136 136">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="rgb(25,194,255)"/><stop offset="1" stop-color="rgb(7,104,217)"/>' +
    '</linearGradient></defs><rect width="136" height="136" fill="url(#g)"/>' +
    '<circle cx="98" cy="40" r="16" fill="rgb(255,236,179)"/>' +
    '<path d="M0 112 L44 64 L78 98 L100 78 L136 112 L136 136 L0 136 Z" fill="rgb(14,40,72)"/>' +
    '</svg>'
)}`;

// The linked files as the Assets lookups would answer: a PDF, a picture, a
// video and a picture whose file is gone. No backend.
const FILES: Record<string, { fileType: string; url: string }> = {
  'file-brief': { fileType: 'pdf', url: 'about:blank' },
  'file-still': { fileType: 'png', url: STILL },
  'file-teaser': {
    fileType: 'webm',
    url: new URL('./teaser.webm', import.meta.url).href,
  },
  'file-gone': { fileType: 'jpg', url: '/missing/file-gone.jpg' },
};
const MEDIA_READS: TaskCardMediaDeps = {
  preview: (id) => () => ({
    id,
    loading: false,
    accessible: id in FILES,
    fileType: FILES[id]?.fileType,
  }),
  signedUrl: async (id) => FILES[id]?.url,
};

const PAGES = [
  task(7, 'Cut 30s UGC ad, v2', S.IN_PROGRESS, NOW + 47.5 * HOUR),
  task(8, 'How we use tasks at Quewd', S.NOT_STARTED),
  task(12, 'Logo reveal order', S.NOT_STARTED),
];

// Tasks whose order still waits on its requirements: the order sets the
// card's awaitingRequirements; here the fixture does.
const AWAITING = new Set(['Logo reveal order']);

function TaskPages() {
  return (
    <main class="mx-auto flex max-w-[640px] flex-col gap-4 py-6 text-ink">
      <For each={PAGES}>
        {(entity) => (
          <div role="region" aria-label={`Task page: ${entity.name}`}>
            <TaskPageHeadView
              title={entity.name}
              properties={() =>
                (entity.properties ?? []).map((sp) =>
                  soupPropertyToProperty(sp)
                )
              }
              awaitingRequirements={AWAITING.has(entity.name)}
            />
          </div>
        )}
      </For>
    </main>
  );
}

// On touch the card sits in the phone swipe row, as in the real list;
// `?swipe=before` draws the row's old opaque panel surface for comparison.
const SWIPE_BEFORE =
  new URLSearchParams(location.search).get('swipe') === 'before';

function Fixture() {
  // The list's minute clock, as TaskList runs it.
  const now = createMinuteClock();
  let list: HTMLElement | undefined;
  if (new URLSearchParams(location.search).has('page')) return <TaskPages />;
  return (
    <main ref={list} class="mx-auto max-w-[640px] text-ink">
      <SwipableRowProvider container={() => list}>
        <div class="quew-card-list" role="grid" aria-label="Task cards">
          <For each={GROUPS}>
            {(group) => (
              <section aria-label={group.label}>
                <TaskGroupHeader
                  row={{
                    kind: 'group-header',
                    id: `group-${group.id}`,
                    groupId: group.id,
                    label: group.label,
                    count: group.tasks.length,
                  }}
                  groupBy="due_window"
                  cards
                  expanded
                  focused={false}
                  columnCount={1}
                  onFocus={() => {}}
                  onToggle={() => {}}
                />
                <For each={group.tasks}>
                  {(entity) => (
                    <Entity.Root
                      role="row"
                      aria-label={entity.name}
                      entity={entity}
                      class="soup-list-entity @container/entity relative group/narrow flex flex-col rounded-xl quew-card-row"
                    >
                      <MaybeEntityRow
                        entityId={entity.id}
                        rowBgClass={
                          SWIPE_BEFORE ? undefined : QUEW_CARD_SWIPE_SURFACE
                        }
                      >
                        <QuewCardLayout
                          entity={entity}
                          calendar={() => calendar}
                          now={now}
                          mediaReads={MEDIA_READS}
                          unread={false}
                          isShared={false}
                          hasNotifications={false}
                          showHitSnippet={false}
                          setSnippetContainerRef={() => {}}
                          chars={0}
                          awaitingRequirements={AWAITING.has(entity.name)}
                        />
                      </MaybeEntityRow>
                    </Entity.Root>
                  )}
                </For>
              </section>
            )}
          </For>
        </div>
      </SwipableRowProvider>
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
