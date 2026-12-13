import '@fontsource-variable/inter';
import '../../../../index.css';
import type { Notification } from '@entity';
import { createSignal, For, type JSX, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { ViewSidebar } from '../../../../components/view-shell/ViewSidebar';
import { macroDarkTheme } from '../../../theme/themes/quewd-dark';
import { themeCssVars } from '../../../theme/utils/themeCssVars';
import { ConversationSectionHeading } from '../../components/conversation-section/heading';
import { SessionStatusGlyph } from '../../components/session-status-glyph/session-status-glyph';
import type { ConversationActions } from '../../context/conversation-actions';
import { conversationFactsAt } from '../../core/conversation-filters';
import { conversationSections } from '../../core/conversation-list';
import type { AgentConversationEntity } from '../../core/recent-conversations';
import { ConversationRow } from '../../views/shared/conversation-row/conversation-row';

/**
 * The real sidebar rows and section rules over sessions held in memory.
 * `window.agentPosts(id)` is the agent posting in a session (its activity
 * moves); `window.openSession(id)` reads its notifications. `?phone` lays it
 * out at phone width.
 */
for (const [key, token] of Object.entries(themeCssVars(macroDarkTheme)))
  document.documentElement.style.setProperty(key, token);

const NOW = Date.now();
const MIN = 60_000;
const ago = (minutes: number) => new Date(NOW - minutes * MIN).toISOString();
const DELAY = 30 * MIN;

type Fixture = {
  id: string;
  name: string;
  turnState: string;
  updated: number;
  /** Minutes since it started; 600 when left out. */
  started?: number;
  notices: {
    tag: string;
    minutes: number;
    excerpt?: string;
    question?: string;
  }[];
};

const fixtures: Fixture[] = [
  {
    id: 'pin-build',
    name: 'Fix the build on release',
    turnState: 'idle',
    updated: 240,
    notices: [],
  },
  {
    id: 'pin-captions',
    name: 'Caption timing pass',
    turnState: 'running',
    updated: 3,
    notices: [],
  },
  {
    id: 'permission',
    name: 'Migrate the orders table',
    turnState: 'blocked',
    updated: 2,
    notices: [
      {
        tag: 'agent_session_waiting_for_input',
        minutes: 2,
        question: 'Allow Bash: bun run migrate?',
      },
    ],
  },
  {
    id: 'question',
    name: 'PayPal payer cleanup',
    turnState: 'idle',
    updated: 12,
    notices: [
      {
        tag: 'agent_session_settled',
        minutes: 12,
        excerpt: 'Tests pass. Should I open the PR?',
      },
    ],
  },
  {
    id: 'stopped-old',
    name: 'Rename scrub: services',
    turnState: 'idle',
    updated: 95,
    notices: [
      { tag: 'agent_session_settled', minutes: 140, excerpt: 'Step 1 done.' },
      { tag: 'agent_session_settled', minutes: 95, excerpt: 'Pushed step 2.' },
    ],
  },
  {
    id: 'stopped-new',
    name: 'Home layout tweaks',
    turnState: 'idle',
    updated: 6,
    notices: [
      { tag: 'agent_session_settled', minutes: 6, excerpt: 'Moved the rail.' },
    ],
  },
  {
    id: 'working',
    name: 'Sound levels audit',
    turnState: 'running',
    updated: 1,
    notices: [],
  },
  {
    id: 'done',
    name: 'Site look review',
    turnState: 'idle',
    updated: 30,
    started: 3000,
    notices: [],
  },
  {
    id: 'past',
    name: 'Header spacing on phones',
    turnState: 'idle',
    updated: 2000,
    started: 9000,
    notices: [],
  },
];

const [updated, setUpdated] = createSignal<Record<string, number>>(
  Object.fromEntries(fixtures.map((item) => [item.id, item.updated]))
);
const [opened, setOpened] = createSignal<ReadonlySet<string>>(new Set());

function entity(item: Fixture): AgentConversationEntity {
  const notifications = (): Notification[] =>
    item.notices.map((notice, index) => ({
      id: `${item.id}-${index}`,
      entity_id: item.id,
      entity_type: 'agent_session',
      created_at: ago(notice.minutes),
      updated_at: ago(notice.minutes),
      notification_event_type: notice.tag,
      sent: true,
      state: opened().has(item.id) ? 'seen' : 'unseen',
      notification_metadata: {
        tag: notice.tag,
        content: {
          sessionId: item.id,
          sessionName: item.name,
          botId: 'bot',
          botName: 'Claude Code',
          turn: index + 1,
          stopReason: 'end_turn',
          excerpt: notice.excerpt,
          question: notice.question ?? '',
        },
      },
    })) as Notification[];
  return {
    type: 'agent_session',
    id: item.id,
    name: item.name,
    ownerId: 'me',
    botId: 'bot',
    harness: 'claude-code',
    status: 'ready',
    turnState: item.turnState,
    createdAt: ago(item.started ?? 600),
    updatedAt: ago(updated()[item.id]),
    notifications,
  } as AgentConversationEntity;
}

const FAVORITES = new Set([
  'agent_session:pin-build',
  'agent_session:pin-captions',
]);
const ACTIONS: ConversationActions = {
  openPullRequest: () => {},
  openBranch: () => {},
  copyBranch: async () => true,
  unarchive: async () => true,
};

declare global {
  interface Window {
    agentPosts: (id: string) => void;
    openSession: (id: string) => void;
  }
}
window.agentPosts = (id) => setUpdated((current) => ({ ...current, [id]: 0 }));
window.openSession = (id) => setOpened((current) => new Set([...current, id]));

function Section(props: {
  label: string;
  rows: AgentConversationEntity[];
  icon?: JSX.Element;
}) {
  return (
    <Show when={props.rows.length > 0}>
      <section aria-label={props.label} class="flex flex-col">
        <ConversationSectionHeading
          title={props.label}
          count={props.rows.length}
          icon={props.icon}
        />
        <ViewSidebar.Nav>
          <For each={props.rows}>
            {(row) => (
              <ConversationRow
                conversation={row}
                mode="code"
                actions={ACTIONS}
                onOpen={() => window.openSession(row.id)}
              />
            )}
          </For>
        </ViewSidebar.Nav>
      </section>
    </Show>
  );
}

function App() {
  const rows = () => fixtures.map(entity);
  const sections = () =>
    conversationSections(
      rows(),
      (row) => conversationFactsAt(row, 'code', false, NOW, DELAY),
      FAVORITES,
      'updated'
    );
  const phone = new URLSearchParams(location.search).has('phone');
  return (
    <aside
      class="m-3 flex flex-col gap-2 rounded-xl border border-edge-frame bg-panel py-2 text-ink"
      style={{ width: phone ? '366px' : '320px' }}
    >
      <Section
        label="Waiting on you"
        rows={sections().waiting}
        icon={<SessionStatusGlyph state="waiting" />}
      />
      <Section label="Favorites" rows={sections().favorites} />
      <Section label="Conversations" rows={sections().conversations} />
    </aside>
  );
}

render(() => <App />, document.getElementById('root')!);
