import type { EntityItem } from '@core/context/quickAccess';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { createEditor } from 'lexical';
import { createSignal, type ParentProps } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INSERT_AGENT_COMMAND_COMMAND,
  REMOVE_AGENT_COMMAND_SEARCH_COMMAND,
} from '../../../plugins/agent-commands';
import {
  INSERT_DOCUMENT_MENTION_COMMAND,
  INSERT_PR_MENTION_COMMAND,
  INSERT_TOOL_MENTION_COMMAND,
} from '../../../plugins/mentions';
import { createMenuOperations } from '../../../shared/inlineMenu';
import { SkillsMenu } from './SkillsMenu';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  delete: vi.fn(),
  create: vi.fn(),
  openAgentsPage: vi.fn(),
  requestConnect: vi.fn(),
}));
const skill = (id: string, name: string, ownerId: string): EntityItem => ({
  kind: 'entity',
  id,
  bucket: 'skill',
  searchText: name.toLowerCase(),
  sortTimestamp: 0,
  timestamps: {},
  data: {
    id,
    name,
    ownerId,
    type: 'document',
    fileType: 'md',
    subType: { type: 'skill' },
  },
});

vi.mock('@app/lib/analytics/analytics-context', () => ({
  useAnalytics: () => ({ track: vi.fn() }),
}));
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'me' }));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({
    openWithSplit: mocks.open,
    popoverSplit: mocks.create,
  }),
}));
vi.mock('@app/features/next-soup/actions/make-delete-action', () => ({
  makeDeleteAction: () => ({
    canExecute: (item: { ownerId: string }) => item.ownerId === 'me',
    execute: mocks.delete,
  }),
}));
vi.mock('@queries/storage/system-skills', () => ({
  useSystemSkillsQuery: () => ({
    skills: () => [{ id: 'builtin', name: 'Built-in guide' }],
    isSystemSkillId: (id: string) => id === 'builtin',
  }),
}));
vi.mock('@queries/soup/slash-menu-pull-requests', () => ({
  useSlashMenuPullRequests: () => ({
    query: { isPending: false, error: null },
    pullRequests: () => [
      {
        id: 'pr-42',
        name: 'Fix skills',
        metadata: { owner: 'macro', repo: 'app', number: 42 },
      },
    ],
  }),
}));
// The signed-in person's own connections: the only list the menu reads.
vi.mock('@queries/connectors', () => ({
  useConnectors: () => ({
    ready: () => true,
    error: () => false,
    list: () => [
      {
        key: 'app/linear',
        name: 'Linear',
        status: 'connected',
        mcp: true,
        connectable: true,
        target: { type: 'app', slug: 'linear' },
      },
      {
        key: 'server/eC5kZXY',
        name: 'Sentry MCP',
        status: 'connected',
        mcp: true,
        connectable: false,
        target: { type: 'server' },
      },
      {
        key: 'app/higgsfield',
        name: 'Higgsfield',
        status: 'notConnected',
        mcp: true,
        connectable: true,
        target: { type: 'app', slug: 'higgsfield' },
      },
    ],
  }),
}));
vi.mock('@app/features/agents-view/primitives/open-page', () => ({
  openAgentsPage: mocks.openAgentsPage,
}));
vi.mock('@core/connectors/pendingConnect', () => ({
  requestConnectApp: mocks.requestConnect,
}));
vi.mock('@core/connectors/ConnectorIcon', () => ({
  ConnectorIcon: () => null,
}));
vi.mock('../MentionsMenu/hooks/useEntityMention', () => ({
  useEntityMention: (options: { searchTerm: () => string }) => ({
    entities: () =>
      [
        skill('mine', 'My skill', 'me'),
        skill('shared', 'Shared skill', 'someone'),
      ].filter((item) =>
        item.searchText.includes(options.searchTerm().toLowerCase())
      ),
  }),
}));
vi.mock('@core/component/ScopedPortal', () => ({
  ScopedPortal: (props: ParentProps) => props.children,
}));
vi.mock('../../../directive/floatWithSelection', () => ({
  floatWithSelection: vi.fn(),
}));
vi.mock('@core/component/EntityIcon', () => ({ EntityIcon: () => null }));
vi.mock('@core/component/UserIcon', () => ({ UserIcon: () => null }));
vi.mock('@core/constant/allBlocks', () => ({
  fileTypeToBlockName: () => 'md',
}));
vi.mock('../../../plugins/mentions', () => ({
  INSERT_DOCUMENT_MENTION_COMMAND: { type: 'insert-document' },
  INSERT_PR_MENTION_COMMAND: { type: 'insert-pr' },
  INSERT_TOOL_MENTION_COMMAND: { type: 'insert-tool' },
}));
vi.mock('@ui', () => ({
  Surface: (props: ParentProps) => <div>{props.children}</div>,
  cn: (base: string) => base,
}));

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

function setup(agent = true) {
  const editor = createEditor();
  const dispatch = vi.spyOn(editor, 'dispatchCommand');
  const menu = createMenuOperations();
  const [commands, setCommands] = createSignal([
    { name: 'compact', description: 'Summarize context', inputHint: null },
  ]);
  render(() => (
    <SkillsMenu
      editor={editor}
      menu={menu}
      agentCommands={agent ? commands : undefined}
      composerTools={{ runtime: () => 'quewd' }}
    />
  ));
  menu.openMenu();
  return { editor, dispatch, menu, setCommands };
}

describe('skill slash menu', () => {
  it('offers skills and PRs before the harness advertises commands', () => {
    const { setCommands } = setup();
    setCommands([]);
    expect(screen.getByText('My skill')).toBeTruthy();
    expect(screen.getByText('Pull requests')).toBeTruthy();
    expect(screen.getByText('Fix skills')).toBeTruthy();
    expect(screen.getByText('No commands available')).toBeTruthy();
  });

  it('inserts a skill through the agent search plugin', () => {
    const { dispatch, menu } = setup();
    fireEvent.click(screen.getByText('My skill'));
    expect(dispatch).toHaveBeenCalledWith(
      REMOVE_AGENT_COMMAND_SEARCH_COMMAND,
      undefined
    );
    expect(dispatch).toHaveBeenCalledWith(INSERT_DOCUMENT_MENTION_COMMAND, {
      documentId: 'mine',
      documentName: 'My skill',
      blockName: 'skill',
    });
    expect(menu.isOpen()).toBe(false);
  });

  it('opens the existing skill without inserting a mention', () => {
    const { dispatch, menu } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit My skill' }));
    expect(mocks.open).toHaveBeenCalledWith(
      { type: 'skill', id: 'mine' },
      { preferNewSplit: true }
    );
    expect(dispatch).not.toHaveBeenCalledWith(
      INSERT_DOCUMENT_MENTION_COMMAND,
      expect.anything()
    );
    expect(menu.isOpen()).toBe(false);
  });

  it('offers deletion only for owned documents and reuses the delete flow', () => {
    setup();
    expect(
      screen.queryByRole('button', { name: 'Delete Shared skill' })
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit Built-in/ })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Delete Built-in/ })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete My skill' }));
    expect(mocks.delete).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'mine' }),
    ]);
  });

  it('navigates across sections and inserts a PR chip then a command', () => {
    const { dispatch, menu } = setup();
    for (let i = 0; i < 10; i++)
      fireEvent.keyDown(document, { key: 'ArrowDown' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(dispatch).toHaveBeenCalledWith(INSERT_PR_MENTION_COMMAND, {
      id: 'pr-42',
      label: 'macro/app#42',
    });
    menu.openMenu();
    for (let i = 0; i < 11; i++)
      fireEvent.keyDown(document, { key: 'ArrowDown' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(dispatch).toHaveBeenCalledWith(INSERT_AGENT_COMMAND_COMMAND, {
      name: 'compact',
      description: 'Summarize context',
      inputHint: null,
    });
  });

  it('filters all sections and keeps new-skill creation selectable', async () => {
    const { menu } = setup();
    menu.setSearchTerm('compact');
    await waitFor(() => expect(screen.queryByText('My skill')).toBeNull());
    expect(screen.queryByText('Fix skills')).toBeNull();
    expect(screen.getByText('/compact')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'skill-compose' })
    );
  });

  it('lists built-in tools first, then the person’s apps, then Connect', () => {
    setup();
    const rows = [...document.querySelectorAll('[data-composer-tool]')].map(
      (row) => row.getAttribute('data-composer-tool')
    );
    expect(rows).toEqual([
      'WebSearch',
      'WebFetch',
      'CreateDocument',
      'ExecuteCode',
      'app/linear',
      'server/eC5kZXY',
      'app/higgsfield',
    ]);
  });

  it('inserts a chip naming the picked app, never plain text', () => {
    const { dispatch, menu } = setup();
    fireEvent.click(screen.getByText('Linear'));
    expect(dispatch).toHaveBeenCalledWith(
      REMOVE_AGENT_COMMAND_SEARCH_COMMAND,
      undefined
    );
    expect(dispatch).toHaveBeenCalledWith(INSERT_TOOL_MENTION_COMMAND, {
      id: 'app/linear',
      name: 'Linear',
      kind: 'app',
      appSlug: 'linear',
    });
    expect(menu.isOpen()).toBe(false);
  });

  it('picks the first built-in tool with Enter and filters as you type', async () => {
    const { dispatch, menu } = setup();
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(dispatch).toHaveBeenCalledWith(INSERT_TOOL_MENTION_COMMAND, {
      id: 'WebSearch',
      name: 'Web search',
      kind: 'builtin',
    });
    menu.openMenu();
    menu.setSearchTerm('run');
    await waitFor(() => expect(screen.queryByText('Web search')).toBeNull());
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(dispatch).toHaveBeenCalledWith(INSERT_TOOL_MENTION_COMMAND, {
      id: 'ExecuteCode',
      name: 'Run code',
      kind: 'builtin',
    });
  });

  it('starts connecting an app that is not connected instead of tagging it', () => {
    const { dispatch } = setup();
    fireEvent.click(screen.getByText('Connect Higgsfield'));
    expect(mocks.requestConnect).toHaveBeenCalledWith('higgsfield');
    expect(dispatch).not.toHaveBeenCalledWith(
      INSERT_TOOL_MENTION_COMMAND,
      expect.anything()
    );
  });

  it('keeps regular chat menus to skills and MCPs with the same edit controls', () => {
    setup(false);
    expect(screen.getByText('Linear')).toBeTruthy();
    expect(screen.queryByText('Pull requests')).toBeNull();
    expect(screen.queryByText('Commands')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit My skill' })).toBeTruthy();
  });
});
