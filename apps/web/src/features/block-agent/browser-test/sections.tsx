import '@app/index.css';
import {
  ContextMenuContent,
  ContextMenuTrigger,
} from '@core/component/ContextMenu';
import { UserContextProvider } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { ContextMenu } from '@kobalte/core/context-menu';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { ImperativeDialogHost } from '@ui';
import { createSignal, For, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { ConversationRowRoot } from '../../agents-view/components/conversation-row/root';
import { ConversationRowStatus } from '../../agents-view/components/conversation-row/status';
import { ConversationRowTitle } from '../../agents-view/components/conversation-row/title';
import {
  conversationDragSource,
  conversationDropTarget,
} from '../../agents-view/components/conversation-sections/drag';
import {
  MoveToSectionButton,
  MoveToSectionItems,
} from '../../agents-view/components/conversation-sections/move-menu';
import { ConversationSectionList } from '../../agents-view/components/conversation-sections/section-list';
import {
  conversationIdentity,
  EMPTY_SECTIONS,
  type SectionsDocument,
} from '../../agents-view/core/conversation-sections';
import type { AgentConversationEntity } from '../../agents-view/core/recent-conversations';
import {
  createSectionsSync,
  type SectionsState,
} from '../../agents-view/core/sections-sync';
import {
  type ConversationSectionsController,
  createConversationSectionsController,
} from '../../agents-view/primitives/conversation-sections-controller';
import type { ConversationSections } from '../../agents-view/queries/conversation-sections';
import { archived, read, setUnread, unread } from './sections-actions-stub';

document.documentElement.dataset.touchDevice = String(isTouchDevice());
const phone = window.matchMedia('(max-width: 600px)').matches;

// --- A pretend server holding the user's sections document ------------------
const params = new URLSearchParams(location.search);
const server: { state: SectionsState; saves: number } = {
  state: { doc: EMPTY_SECTIONS, version: 0 },
  saves: 0,
};
const hand = (section: string) => ({ section, by: 'user' as const });
const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
if (params.get('seed') !== 'empty') {
  const placements: SectionsDocument['placements'] = {};
  for (const id of ids('cp', 13))
    placements[`agent_session:${id}`] = hand('client');
  for (const id of ids('ph', 3))
    placements[`agent_session:${id}`] = hand('history');
  server.state = {
    version: 4,
    doc: {
      version: 1,
      sections: [
        {
          id: 'client',
          name: 'Client Production',
          sort: 'updated',
          collapsed: false,
        },
        {
          id: 'history',
          name: 'Production History',
          sort: 'updated',
          collapsed: false,
        },
      ],
      placements,
      classified: {},
    },
  };
}
(window as unknown as Record<string, unknown>).__server = () => server;

const clientTitles = [
  'Hook rewrite for the roofing spot',
  'Caption pass, version two',
  'B-roll list for the kitchen client',
  'Voiceover retake notes',
  'Thumbnail options',
  'Color grade questions',
  'Music bed choices',
  'Intro cut tighter',
  'Outro call to action',
  'Reshoot schedule',
  'Pickup lines for scene 4',
  'Review comments from the client',
  'Final export checklist',
];
const historyTitles = [
  'Spring launch recap',
  'Old brand film notes',
  'Winter promo timeline',
];
const now = Date.UTC(2026, 11, 18, 12, 0, 0);
const row = (
  id: string,
  name: string,
  minutesAgo: number,
  createdMs?: number
) =>
  ({
    type: 'agent_session',
    id,
    name,
    createdAt: new Date(
      createdMs ?? now - (minutesAgo + 600) * 60_000
    ).toISOString(),
    updatedAt: new Date(now - minutesAgo * 60_000).toISOString(),
  }) as unknown as AgentConversationEntity;

const baseRows: AgentConversationEntity[] = [
  ...clientTitles.map((title, i) => row(`cp${i + 1}`, title, 20 + i * 15)),
  ...historyTitles.map((title, i) => row(`ph${i + 1}`, title, 400 + i * 30)),
  row('free1', 'Quick question about pricing', 5),
  row('free2', 'Weekend plans', 70),
];
const [rows, setRows] = createSignal<AgentConversationEntity[]>(baseRows);
setUnread(new Set(['cp2', 'cp9', 'ph2', 'free1']));

// --- The sections store: the real sync engine against that server -----------
const [state, setState] = createSignal<SectionsState | undefined>();
const sync = createSectionsSync({
  read: () => state(),
  write: setState,
  load: async () => ({ ...server.state }),
  save: async (doc, base) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (base !== server.state.version) return { kind: 'conflict' };
    server.state = { doc, version: base + 1 };
    server.saves += 1;
    return { kind: 'saved', version: base + 1 };
  },
});
setState({ ...server.state });
const sections: ConversationSections = {
  doc: () => state()?.doc ?? EMPTY_SECTIONS,
  loaded: () => state() !== undefined,
  update: sync.update,
};

const visible = () => rows().filter((item) => !archived().has(item.id));
let newChats = 0;
let controller!: ConversationSectionsController;
const fixtureHooks = window as unknown as Record<string, unknown>;
fixtureHooks.__addThreads = (titles: string[]) =>
  setRows([
    ...titles.map((title, i) => row(`new-${rows().length + i}`, title, 1 + i)),
    ...rows(),
  ]);

const hasUnread = (item: AgentConversationEntity) =>
  unread().has(item.id) && !read().has(item.id);

function Row(props: { item: AgentConversationEntity }) {
  const item = () => props.item;
  const identity = () => conversationIdentity(item());
  const rowBody = () => (
    <ConversationRowRoot
      id={item().id}
      title={item().name ?? ''}
      kind="chat"
      state="dormant"
      unread={hasUnread(item())}
    >
      <ConversationRowStatus />
      <ConversationRowTitle />
    </ConversationRowRoot>
  );
  return (
    <Show
      when={phone}
      fallback={
        <div {...conversationDragSource(identity)}>
          <ContextMenu>
            <ContextMenuTrigger as="div" class="block w-full">
              {rowBody()}
            </ContextMenuTrigger>
            <ContextMenu.Portal>
              <ContextMenuContent class="min-w-44">
                <MoveToSectionItems
                  sections={controller.sectionRecords()}
                  current={controller.sectionIdOf(item())}
                  onMove={(section) => controller.move(item(), section)}
                />
              </ContextMenuContent>
            </ContextMenu.Portal>
          </ContextMenu>
        </div>
      }
    >
      <div class="flex items-center">
        <div class="min-w-0 flex-1">{rowBody()}</div>
        <Show when={controller.hasSections()}>
          <MoveToSectionButton
            name={item().name ?? ''}
            sections={controller.sectionRecords()}
            current={controller.sectionIdOf(item())}
            onMove={(section) => controller.move(item(), section)}
          />
        </Show>
      </div>
    </Show>
  );
}

function Sidebar() {
  controller = createConversationSectionsController({
    sections,
    conversations: visible,
    allConversations: visible,
    startNewChat: () => {
      newChats += 1;
      // The chat the pencil starts shows up in the list a moment later.
      setTimeout(() => {
        setRows([
          row(`made${newChats}`, `Fresh chat ${newChats}`, 0, Date.now()),
          ...rows(),
        ]);
      }, 150);
    },
  });
  const [recentOver, setRecentOver] = createSignal(false);
  return (
    <div
      class="agents-scope flex min-h-0 flex-col gap-2 overflow-y-auto p-2 [--sidebar-action-inset:6px] [--sidebar-control-size:28px] [--sidebar-icon-slot:18px] [--sidebar-item-inset:10px] [--sidebar-row-height:32px]"
      classList={{
        'w-[300px] border-r border-edge-muted bg-surface-1 h-dvh': !phone,
        'w-full h-dvh px-3 [--sidebar-row-height:44px] [--sidebar-control-size:36px]':
          phone,
      }}
      data-sidebar=""
    >
      <div class="flex items-center justify-between px-2 pt-1">
        <h1 class="text-sm font-semibold">Conversations</h1>
        <button
          type="button"
          data-new-section=""
          class="rounded-lg px-2 py-1 text-xs text-ink-muted hover:text-ink"
          onClick={() => controller.newSection()}
        >
          New section
        </button>
      </div>
      <ConversationSectionList
        phone={phone}
        controller={controller}
        hasUnread={hasUnread}
        renderRow={(item) => <Row item={item} />}
        frame={(block) => (
          <div classList={{ 'rounded-[20px] bg-surface-3 py-1': phone }}>
            {block}
          </div>
        )}
      />
      <div
        data-conversation-recent=""
        classList={{ 'rounded-lg ring-1 ring-accent/40': recentOver() }}
        {...conversationDropTarget(
          (identity) => controller.moveByIdentity(identity, null),
          setRecentOver
        )}
      >
        <Show when={controller.hasSections() && controller.recent().length > 0}>
          <div class="flex h-8 items-center px-2 text-xs font-medium text-ink-muted">
            Recent
          </div>
        </Show>
        <For each={controller.recent()}>{(item) => <Row item={item} />}</For>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Fixture root missing');
render(
  () => (
    <QueryClientProvider client={new QueryClient()}>
      <UserContextProvider>
        <main class="flex h-dvh bg-surface text-ink">
          <Sidebar />
          <ImperativeDialogHost />
        </main>
      </UserContextProvider>
    </QueryClientProvider>
  ),
  root
);
