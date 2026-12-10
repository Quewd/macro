import { SERVICE_SEARCH_DEBOUNCE_MS } from '@app/features/soup/search/service-debounce';
import type {
  Bucket,
  EntityItem,
  QuickAccessItem,
  QuickAccessList,
  QuickAccessListOptions,
} from '@core/context/quickAccess/types';
import type { CommandWithInfo } from '@core/hotkey/getCommands';
import { createEffect, createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CACHE_SEARCH_BUDGET_MS,
  type CommandServiceSearch,
  type CommandServiceSearchSource,
  useEntitySearch,
} from './queries/entity-search';
import type { CategoryFilter } from './types';
import {
  type CommandMenuItem,
  isHeaderItem,
  nextSelectableIndex,
  RECENT_CHAT_LIMIT,
  useCommandItems,
} from './useCommandItems';

const mocks = vi.hoisted(() => ({
  list: undefined as QuickAccessList | undefined,
  requestedBuckets: [] as Bucket[],
  entityMode: (): boolean => false,
  scope: (): CommandWithInfo[] => [],
  goTo: [] as CommandWithInfo[],
  global: undefined as CommandWithInfo[] | undefined,
}));
// These tests exercise entity loading independently of Projects and its providers.
vi.mock('@queries/team/members', () => ({
  useTeamMembers: () => ({
    users: () => [],
    isLoading: () => false,
    isError: () => false,
  }),
}));
vi.mock('@app/lib/analytics/posthog', () => ({
  useFeatureFlag: () => () => ({ enabled: false, loading: false }),
}));
vi.mock('@core/context/user', () => ({
  useUserId: () => () => 'owner',
}));
vi.mock('@app/constants/hotkeys', () => ({
  GO_TO_COMMAND_SCOPE: 'go-to',
  GO_TO_LEADER_KEY: 'g',
}));
vi.mock('@core/context/quickAccess', () => ({
  exclude: () => ['note', 'channel'],
  useQuickAccess: () => ({
    useList: (options: Bucket | QuickAccessListOptions) => {
      if (typeof options === 'string') return { items: () => [] };
      mocks.requestedBuckets = [...options.buckets];
      if (!mocks.list) throw new Error('Missing test list');
      return mocks.list;
    },
    usesRecordSelection: () => false,
    usesSearchProjection: () => true,
  }),
}));
vi.mock('@core/hotkey/getCommands', () => ({
  getActiveCommandsFromScope: (scope: string) =>
    scope === 'go-to'
      ? mocks.goTo
      : (mocks.global ?? [
          {
            scopeId: 'global',
            description: 'Create',
            runWithInputFocused: true,
            scopeLevel: 0,
            hotkeyIsShadowed: false,
          },
        ]),
}));
vi.mock('@core/hotkey/state', () => ({
  activeScope: () => 'global',
  hotkeyScopeTree: new Map(),
}));
vi.mock('./recency', () => ({ getCommandLastUsedAt: () => undefined }));
vi.mock('./state', () => ({
  CommandState: {
    commandScopeCommands: () => mocks.scope(),
    isEntityActionMode: () => mocks.entityMode(),
  },
}));

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  mocks.goTo = [];
  mocks.global = undefined;
});
function setup(query = '', serviceSearch?: CommandServiceSearch) {
  return createRoot((cleanup) => {
    dispose = cleanup;
    const [items, setItems] = createSignal<QuickAccessItem[]>([]);
    const [loading, setLoading] = createSignal(true);
    const [searching, setSearching] = createSignal(false);
    const [error, setError] = createSignal<unknown>();
    const [text, setQuery] = createSignal(query);
    const [category, setCategory] = createSignal<CategoryFilter>('all');
    const [entityMode, setEntityMode] = createSignal(false);
    const [scope, setScope] = createSignal<CommandWithInfo[]>([]);
    mocks.entityMode = entityMode;
    mocks.scope = scope;
    mocks.list = {
      items,
      isLoading: loading,
      isSearching: searching,
      totalCount: () => items().length,
      hasMore: () => false,
      isLoadingMore: () => false,
      error,
      loadMore: async () => {},
    };
    const result = useCommandItems(text, category, {
      searchActive: () => true,
      serviceSearch,
    });
    return {
      result,
      setItems,
      setLoading,
      setSearching,
      setError,
      setQuery,
      setCategory,
      setEntityMode,
      setScope,
    };
  });
}

const entity: QuickAccessItem = {
  id: 'document',
  kind: 'entity',
  bucket: 'note',
  searchText: 'Document',
  sortTimestamp: 1,
  timestamps: {},
  data: {
    id: 'document',
    type: 'document',
    fileType: 'md',
    name: 'Document',
    ownerId: 'owner',
  },
};

describe('command menu entity loading', () => {
  it('keeps commands available while entities load, then shows arriving results', () => {
    const { result, setItems, setLoading, setCategory } = setup();
    setCategory('commands');
    expect(result.items().map((item) => item.kind)).toEqual(['command']);
    setCategory('all');
    expect(result.isLoadingEntities()).toBe(true);
    setItems([entity]);
    setCategory('documents');
    expect(result.items().map((item) => item.kind)).toEqual(['entity']);
    setCategory('all');
    // A dirty follow-up may still be fetching; available entities remove the notice.
    expect(result.isLoadingEntities()).toBe(false);
    setLoading(false);
    expect(result.isLoadingEntities()).toBe(false);
  });

  it('reports a typed search as pending until the cache answers it, even with rows listed', () => {
    const { result, setItems, setLoading, setSearching } = setup('Document');
    setSearching(true);
    setItems([entity]);
    expect(result.items().some((item) => item.kind === 'entity')).toBe(true);
    expect(result.isSearchingEntities()).toBe(true);
    // Listed rows still clear the empty-list notice.
    expect(result.isLoadingEntities()).toBe(false);
    setSearching(false);
    // A replay of the answered window is not a pending search.
    expect(result.isSearchingEntities()).toBe(false);
    setLoading(false);
    expect(result.isSearchingEntities()).toBe(false);
  });

  it('does not report a pending search for the recency list', () => {
    const { result, setSearching } = setup();
    setSearching(true);
    expect(result.isSearchingEntities()).toBe(false);
  });

  /** A search service stub: what it was asked, and the names it answers. */
  function serviceStub() {
    const [answer, setAnswer] = createSignal<EntityItem[]>();
    const asked: string[] = [];
    let active: () => boolean = () => false;
    let types: () => readonly string[] | undefined = () => undefined;
    const source = (
      search: () => string,
      isActive: () => boolean,
      kinds: () => readonly string[] | undefined
    ): CommandServiceSearchSource => {
      active = isActive;
      types = kinds;
      return {
        items: () => {
          if (!isActive()) return [];
          asked.push(search());
          return answer() ?? [];
        },
        isAsking: isActive,
        isLoading: () => isActive() && answer() === undefined,
        error: () => undefined,
      };
    };
    return {
      source,
      setAnswer,
      asked,
      active: () => active(),
      types: () => types(),
    };
  }

  const channel: EntityItem = {
    id: 'battlefield',
    kind: 'entity',
    bucket: 'channel',
    searchText: 'battlefield',
    sortTimestamp: 1,
    timestamps: {},
    data: {
      id: 'battlefield',
      type: 'channel',
      name: 'battlefield',
      ownerId: 'owner',
      channelType: 'public',
    },
  };

  it('lists the search service names once the cache misses its budget for a typed search', () => {
    vi.useFakeTimers();
    try {
      const service = serviceStub();
      const { result, setSearching, setCategory } = setup(
        'battlefield',
        service.source
      );
      setSearching(true);
      vi.advanceTimersByTime(CACHE_SEARCH_BUDGET_MS - 1);
      expect(service.active()).toBe(false);
      expect(result.items().some((item) => item.kind === 'entity')).toBe(false);

      vi.advanceTimersByTime(1);
      expect(service.active()).toBe(true);
      // Still waiting on both: the notice stays.
      expect(result.isSearchingEntities()).toBe(true);

      service.setAnswer([channel]);
      expect(
        result
          .items()
          .filter((item) => item.kind === 'entity')
          .map((item) => item.id)
      ).toEqual(['battlefield']);
      expect(service.asked.at(-1)).toBe('battlefield');
      // The service has answered for the late cache.
      expect(result.isSearchingEntities()).toBe(false);

      // A category that doesn't hold channels leaves its rows out.
      setCategory('documents');
      expect(result.items().some((item) => item.id === 'battlefield')).toBe(
        false
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('narrows the service request to a picked category, and asks nothing for people', () => {
    const service = serviceStub();
    const { setError, setCategory } = setup('battlefield', service.source);
    setError(new Error('owner handoff blocked'));
    expect(service.active()).toBe(true);
    // All asks for every kind.
    expect(service.types()).toBeUndefined();
    setCategory('channels');
    expect(service.active()).toBe(true);
    expect(service.types()).toEqual(['channel']);
    setCategory('documents');
    expect(service.types()).toEqual(['doc', 'folder']);
    setCategory('people');
    expect(service.active()).toBe(false);
  });

  it('asks the search service at once when the cache fails a typed search', () => {
    const service = serviceStub();
    const { setError } = setup('battlefield', service.source);
    expect(service.active()).toBe(false);
    setError(new Error('owner handoff blocked'));
    expect(service.active()).toBe(true);
  });

  it('asks the search service once typing pauses, not on every keystroke', () => {
    vi.useFakeTimers();
    try {
      const requests: string[] = [];
      const source = (
        search: () => string,
        active: () => boolean
      ): CommandServiceSearchSource => {
        // A query per text the service is asked for, as its query key is.
        createEffect(() => {
          if (active() && search()) requests.push(search());
        });
        return {
          items: () => [],
          isAsking: active,
          isLoading: () => false,
          error: () => undefined,
        };
      };
      const { setQuery, setError } = setup('', source);
      // The cache fails every search, so the service is asked from the first key.
      setError(new Error('owner handoff blocked'));
      for (const text of ['b', 'bu', 'bud', 'budg', 'budge', 'budget']) {
        setQuery(text);
        vi.advanceTimersByTime(80);
      }
      vi.advanceTimersByTime(SERVICE_SEARCH_DEBOUNCE_MS);
      expect(requests).toEqual(['budget']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the search service alone while the cache answers in time', () => {
    vi.useFakeTimers();
    try {
      const service = serviceStub();
      const { setSearching, setItems } = setup('battlefield', service.source);
      setSearching(true);
      vi.advanceTimersByTime(CACHE_SEARCH_BUDGET_MS / 2);
      setItems([channel]);
      setSearching(false);
      vi.advanceTimersByTime(CACHE_SEARCH_BUDGET_MS * 2);
      expect(service.active()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('distinguishes loading from a settled empty entity category', () => {
    const { result, setCategory, setLoading } = setup();
    setCategory('documents');
    expect(result.items()).toEqual([]);
    expect(result.isLoadingEntities()).toBe(true);
    setLoading(false);
    expect(result.items()).toEqual([]);
    expect(result.isLoadingEntities()).toBe(false);
  });

  it('does not report entity loading in commands, entity actions, or nested command scopes', () => {
    const { result, setCategory, setEntityMode, setScope } = setup();
    setCategory('commands');
    expect(result.isLoadingEntities()).toBe(false);
    setCategory('all');
    setEntityMode(true);
    expect(result.isLoadingEntities()).toBe(false);
    setEntityMode(false);
    setScope([
      {
        scopeId: 'nested',
        description: 'Nested',
        runWithInputFocused: true,
        scopeLevel: 0,
        hotkeyIsShadowed: false,
      },
    ]);
    expect(result.isLoadingEntities()).toBe(false);
  });
});

describe('command menu database categories', () => {
  it('keeps databases discoverable in All and Documents without view history', () => {
    const { result, setItems, setLoading, setCategory, setQuery } = setup();
    const database: QuickAccessItem = {
      id: 'book-organizer',
      kind: 'entity',
      bucket: 'database',
      searchText: 'Book Organizer',
      sortTimestamp: 1,
      timestamps: { createdAt: '2026-09-01T00:00:00Z' },
      data: {
        type: 'database',
        id: 'book-organizer',
        name: 'Book Organizer',
        ownerId: 'owner',
        grant: 'owner',
        createdAt: '2026-09-01T00:00:00Z',
      },
    };
    setItems([database]);
    setLoading(false);
    setQuery('Book');
    for (const category of ['all', 'documents'] as const) {
      setCategory(category);
      expect(result.items()).toContain(database);
      expect(mocks.requestedBuckets).toContain('database');
    }
  });
});

describe('command menu agents category', () => {
  it('lists recent agent sessions in Agents', () => {
    const { result, setItems, setLoading, setCategory } = setup();
    const session: QuickAccessItem = {
      id: 'session',
      kind: 'entity',
      bucket: 'agent_session',
      searchText: 'Fix the build',
      sortTimestamp: 1,
      timestamps: { viewedAt: '2026-11-18T00:00:00Z' },
      data: {
        type: 'agent_session',
        id: 'session',
        name: 'Fix the build',
        ownerId: 'owner',
        botId: 'bot',
        status: 'idle',
      },
    };
    setItems([session]);
    setLoading(false);
    setCategory('chats');
    expect(mocks.requestedBuckets).toContain('agent_session');
    expect(result.items()).toContain(session);
  });
});

it('keeps desktop All email-free while mobile composes emails without desktop command state', () => {
  const { result, setEntityMode, setItems } = setup();
  result.items();
  expect(mocks.requestedBuckets).not.toContain('email');
  setEntityMode(true);
  const email: QuickAccessItem = {
    id: 'thread',
    kind: 'entity',
    bucket: 'email',
    searchText: 'Weekly update Teo',
    sortTimestamp: 1,
    timestamps: {},
    data: {
      type: 'email',
      id: 'thread',
      name: 'Weekly update',
      ownerId: 'owner',
      isRead: true,
      isDraft: false,
      isImportant: false,
      done: false,
    },
  };
  setItems([email]);
  createRoot((cleanup) => {
    const mobile = useEntitySearch(
      () => 'teo',
      () => 'email',
      { enabled: () => true }
    );
    expect(mocks.requestedBuckets).toEqual(['email']);
    expect(mobile.rankItems(mobile.items(), 'teo')).toEqual([email]);
    cleanup();
  });
});

describe('command menu go-to sequences', () => {
  it('shows a letter on the command it runs when a focused view claims it', () => {
    const goTo = (
      description: string,
      handlerPriority?: CommandWithInfo['handlerPriority']
    ) => ({
      scopeId: 'go-to',
      description,
      hotkeys: ['t' as const],
      handlerPriority,
      runWithInputFocused: false,
      scopeLevel: 0,
      hotkeyIsShadowed: false,
    });
    mocks.goTo = [goTo('Go to Tasks'), goTo('Go to Sent', 3)];
    const { result, setCategory } = setup();
    setCategory('commands');

    const item = (description: string) => {
      const found = result
        .items()
        .find(
          (item) =>
            item.kind === 'command' && item.data.description === description
        );
      return found?.kind === 'command' ? found : undefined;
    };
    expect(item('Go to Sent')?.displayHotkeySequence).toEqual([
      { shortcut: 'g' },
      { shortcut: 't' },
    ]);
    expect(item('Go to Sent')?.hideHotkey).toBe(false);
    expect(item('Go to Tasks')?.displayHotkeySequence).toBeUndefined();
    expect(item('Go to Tasks')?.hideHotkey).toBe(true);
  });
});

describe('command menu empty palette', () => {
  const command = (
    description: string,
    hotkeyToken?: string
  ): CommandWithInfo => ({
    scopeId: 'global',
    description,
    hotkeyToken: hotkeyToken as CommandWithInfo['hotkeyToken'],
    runWithInputFocused: true,
    scopeLevel: 0,
    hotkeyIsShadowed: false,
  });

  const chat = (id: string, sortTimestamp: number): QuickAccessItem => ({
    id,
    kind: 'entity',
    bucket: id.startsWith('legacy') ? 'chat' : 'agent_session',
    searchText: id,
    sortTimestamp,
    timestamps: {},
    data: {
      type: 'agent_session',
      id,
      name: id,
      ownerId: 'owner',
      botId: 'bot',
      status: 'idle',
    },
  });

  function emptyPalette() {
    mocks.global = [
      command('Create'),
      command('Change theme'),
      command('Go to Settings', 'global.toggleSettings'),
    ];
    mocks.goTo = [command('Go to Search', 'sidebar.goTo.search')];
    const palette = setup();
    const chats = Array.from({ length: 11 }, (_, index) =>
      chat(`session-${index}`, 100 + index)
    );
    palette.setItems([entity, chat('legacy-chat', 500), ...chats]);
    palette.setLoading(false);
    return palette;
  }

  const describeRow = (item: CommandMenuItem) => {
    if (isHeaderItem(item)) return `# ${item.title}`;
    if (item.kind === 'command') {
      const { description } = item.data;
      return typeof description === 'function' ? description() : description;
    }
    return item.id;
  };

  it('lists Quick actions, then the 8 most recent chats, under headers', () => {
    const { result } = emptyPalette();
    expect(result.items().map(describeRow)).toEqual([
      '# Quick actions',
      'New chat',
      'Search',
      'Settings',
      '# Recent chats',
      'legacy-chat',
      'session-10',
      'session-9',
      'session-8',
      'session-7',
      'session-6',
      'session-5',
      'session-4',
    ]);
    const chats = result.items().filter((item) => item.kind === 'entity');
    expect(chats).toHaveLength(RECENT_CHAT_LIMIT);
  });

  it('runs the app own Search and Settings commands from Quick actions', () => {
    const { result } = emptyPalette();
    const tokens = result
      .items()
      .flatMap((item) =>
        item.kind === 'command' ? [item.data.hotkeyToken ?? 'none'] : []
      );
    expect(tokens).toEqual([
      'none',
      'sidebar.goTo.search',
      'global.toggleSettings',
    ]);
  });

  it('leaves out the chats header when there are no chats', () => {
    mocks.global = [command('Create')];
    const { result, setLoading } = setup();
    setLoading(false);
    expect(result.items().map(describeRow)).toEqual([
      '# Quick actions',
      'New chat',
    ]);
  });

  it('goes back to ranked results once something is typed', () => {
    const { result, setQuery } = emptyPalette();
    setQuery('session');
    expect(result.items().some(isHeaderItem)).toBe(false);
  });

  it('never lets the arrow keys select a header', () => {
    const { result } = emptyPalette();
    const items = result.items();
    const recentHeader = items.findIndex(
      (item) => isHeaderItem(item) && item.id === 'header:recent-chats'
    );
    // Opening resets to the top, which is a header: the first action.
    expect(nextSelectableIndex(items, undefined, 0)).toBe(1);
    // Down from the last action onto the chats header: the first chat.
    expect(nextSelectableIndex(items, recentHeader - 1, recentHeader)).toBe(
      recentHeader + 1
    );
    // Up from the first chat onto the header: the last action.
    expect(nextSelectableIndex(items, recentHeader + 1, recentHeader)).toBe(
      recentHeader - 1
    );
    // Up from the first action onto the top header wraps to the last chat.
    expect(nextSelectableIndex(items, 1, 0)).toBe(items.length - 1);
    // Down from the last chat wraps to the top header, then the first action.
    expect(nextSelectableIndex(items, items.length - 1, 0)).toBe(1);
    // Walking down with the arrow key visits every row but no header.
    const visited: number[] = [];
    let index = nextSelectableIndex(items, undefined, 0);
    for (let step = 0; step < items.length; step++) {
      visited.push(index);
      const to = (index + 1) % items.length;
      index = nextSelectableIndex(items, index, to);
    }
    expect(visited.every((at) => !isHeaderItem(items[at]!))).toBe(true);
  });
});
