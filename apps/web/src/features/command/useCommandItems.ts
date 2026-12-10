import { GO_TO_COMMAND_SCOPE, GO_TO_LEADER_KEY } from '@app/constants/hotkeys';
import { openAgentComposer } from '@app/features/agents-view/primitives/open-composer';
import { inEnglish, t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import type {
  EntityItem,
  QuickAccessItem,
  UserItem,
} from '@core/context/quickAccess';
import { HotkeyTags } from '@core/hotkey/constants';
import {
  type CommandWithInfo,
  getActiveCommandsFromScope,
} from '@core/hotkey/getCommands';
import { activeScope, hotkeyScopeTree } from '@core/hotkey/state';
import { TOKENS } from '@core/hotkey/tokens';
import type { HotkeyCommand, ValidHotkey } from '@core/hotkey/types';
import type { TimestampedItem } from '@core/util/freshSort';
import { mergeSortedArrays } from '@core/util/list';
import { startsWordsOf } from '@core/util/name-match-score';
import type { CrmContactEntity } from '@entity';
import GearIcon from '@icon/system/regular/gear.svg';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import { type Accessor, createMemo } from 'solid-js';
import { channelNameQuery } from './core/channel-name-query';
import {
  type CreateProjectCommandItem,
  newProjectCommand,
} from './project-items';
import {
  type CommandServiceSearch,
  useEntitySearch,
} from './queries/entity-search';
import { SHORT_QUERY_LENGTH, sameRankInput } from './rank-command-search-items';
import { getCommandLastUsedAt } from './recency';
import { CommandState } from './state';
import type { CategoryFilter, DisplayHotkeyStep } from './types';

/** Command item type - local to command menu, not part of quickAccess */
type CommandItem = {
  id: string;
  kind: 'command';
  bucket: 'command';
  searchText: string;
  sortTimestamp: number;
  timestamps: TimestampedItem;
  data: HotkeyCommand;
  displayHotkey?: string;
  displayHotkeySequence?: DisplayHotkeyStep[];
  /** Its keys run another command here, as a focused view's go-to letter. */
  hideHotkey?: boolean;
};

/** Search item: triggers full-text search in the sidebar Search view */
type SearchItem = {
  id: string;
  kind: 'search';
  bucket: 'search';
  searchText: string;
  sortTimestamp: number;
  timestamps: TimestampedItem;
  query: string;
  category: CategoryFilter;
};

/** Ask-AI item: opens a new AI chat seeded with the query */
type AskAiItem = {
  id: string;
  kind: 'ask-ai';
  bucket: 'ask-ai';
  searchText: string;
  sortTimestamp: number;
  timestamps: TimestampedItem;
  query: string;
};

/**
 * A group label in the list ("Quick actions", "Recent chats"). It is never
 * selected: the arrow keys and the pointer pass over it.
 */
type HeaderItem = {
  id: string;
  kind: 'header';
  bucket: 'header';
  searchText: string;
  sortTimestamp: number;
  timestamps: TimestampedItem;
  readonly title: string;
};

/** Combined item type for command menu (quickAccess items + commands) */
type CommandMenuItem =
  | QuickAccessItem
  | CommandItem
  | SearchItem
  | AskAiItem
  | CreateProjectCommandItem
  | HeaderItem;

export type PaginationControls = {
  windowKey?: Accessor<string | undefined>;
  hasMore: Accessor<boolean>;
  isLoadingMore: Accessor<boolean>;
  loadMore: () => Promise<void>;
};

/** CRM contacts matching a typed query, beyond those Quick Access holds. */
export type CommandContactSource = PaginationControls & {
  contacts: Accessor<CrmContactEntity[]>;
  /** Exact personal-contact resolution for this bounded CRM window. */
  users?: Accessor<UserItem[]>;
  isLoading: Accessor<boolean>;
  error: Accessor<Error | undefined>;
};

function isCommandItem(item: CommandMenuItem): item is CommandItem {
  return item.kind === 'command';
}

function isEntityItem(item: CommandMenuItem): item is EntityItem {
  return item.kind === 'entity';
}

function isUserItem(item: CommandMenuItem): item is UserItem {
  return item.kind === 'user';
}

function isSearchItem(item: CommandMenuItem): item is SearchItem {
  return item.kind === 'search';
}

function isAskAiItem(item: CommandMenuItem): item is AskAiItem {
  return item.kind === 'ask-ai';
}

function isHeaderItem(item: CommandMenuItem): item is HeaderItem {
  return item.kind === 'header';
}

/** How many recent chats the empty palette lists. */
export const RECENT_CHAT_LIMIT = 8;

/** The Quick Access buckets the palette's Chats tab lists. */
const CHAT_BUCKETS: ReadonlySet<string> = new Set(['agent_session', 'chat']);

function makeHeaderItem(id: string, title: () => string): HeaderItem {
  return {
    id: `header:${id}`,
    kind: 'header',
    bucket: 'header',
    searchText: '',
    sortTimestamp: 0,
    timestamps: { viewedAt: undefined, updatedAt: undefined },
    get title() {
      return title();
    },
  };
}

/**
 * The palette before anything is typed (ChatGPT's search palette): Quick
 * actions, then the most recent chats, each under its own header.
 */
export function emptyQueryItems(
  quickActions: readonly CommandMenuItem[],
  cached: readonly CommandMenuItem[]
): CommandMenuItem[] {
  const chats = cached
    .filter((item) => isEntityItem(item) && CHAT_BUCKETS.has(item.bucket))
    .sort((a, b) => b.sortTimestamp - a.sortTimestamp)
    .slice(0, RECENT_CHAT_LIMIT);
  return [
    ...(quickActions.length > 0
      ? [
          makeHeaderItem('quick-actions', () =>
            t('commandMenu.headerQuickActions')
          ),
          ...quickActions,
        ]
      : []),
    ...(chats.length > 0
      ? [
          makeHeaderItem('recent-chats', () =>
            t('commandMenu.headerRecentChats')
          ),
          ...chats,
        ]
      : []),
  ];
}

/**
 * The index the selection lands on when it moves from `from` to `to`: the
 * nearest row that isn't a header, in the direction it moved, wrapping at the
 * ends as the arrow keys do. -1 when no row can be selected.
 */
export function nextSelectableIndex(
  items: readonly CommandMenuItem[],
  from: number | undefined,
  to: number
): number {
  if (items.length === 0) return -1;
  if (to >= 0 && to < items.length && !isHeaderItem(items[to]!)) return to;
  // One row up, or wrapping from the first row to the last, moves up; any
  // other change (a step down, a reset to the top) moves down.
  const movedUp =
    from !== undefined &&
    (to === from - 1 || (from === 0 && to === items.length - 1));
  const step = movedUp ? -1 : 1;
  for (let offset = 1; offset <= items.length; offset++) {
    const index =
      (((to + step * offset) % items.length) + items.length) % items.length;
    if (!isHeaderItem(items[index]!)) return index;
  }
  return -1;
}

/** A command the palette lists under Quick actions, by its own name. */
function quickAction(
  id: string,
  data: HotkeyCommand,
  description: () => string,
  icon: HotkeyCommand['icon']
): CommandItem {
  return {
    id: `quick-action:${id}`,
    kind: 'command',
    bucket: 'command',
    searchText: description(),
    sortTimestamp: 0,
    timestamps: { viewedAt: undefined, updatedAt: undefined },
    data: { ...data, description, icon, commandPaletteIcon: undefined },
  };
}

/** Starts a new chat with Q in the active split, as the rail's New does. */
const NEW_CHAT_COMMAND: HotkeyCommand = {
  scopeId: 'global',
  description: () => t('nav.newChat'),
  runWithInputFocused: true,
  icon: PlusIcon,
  keyDownHandler: () => {
    const manager = globalSplitManager();
    if (!manager) return false;
    openAgentComposer(manager);
    return true;
  },
};

/**
 * New chat, Search and Settings. Search and Settings run the app's own
 * commands (so their keys show), when those are registered.
 */
function quickActionItems(commands: readonly CommandItem[]): CommandItem[] {
  const byToken = (token: string) =>
    commands.find((item) => item.data.hotkeyToken === token)?.data;
  const search = byToken(TOKENS.sidebar.goTo.search);
  const settings = byToken(TOKENS.global.toggleSettings);
  return [
    quickAction('new-chat', NEW_CHAT_COMMAND, () => t('nav.newChat'), PlusIcon),
    ...(search
      ? [quickAction('search', search, () => t('nav.search'), SearchIcon)]
      : []),
    ...(settings
      ? [quickAction('settings', settings, () => t('nav.settings'), GearIcon)]
      : []),
  ];
}

/** Categories that surface a "Search for [query]" row in the command menu */
const SEARCHABLE_CATEGORIES: ReadonlySet<CategoryFilter> = new Set([
  'all',
  'channels',
  'dms',
  'documents',
  'tasks',
  'chats',
]);

/** Scripts written without spaces between words (Chinese, Japanese, Thai). */
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

function makeSearchItem(query: string, category: CategoryFilter): SearchItem {
  return {
    id: `search:${category}:${query}`,
    kind: 'search',
    bucket: 'search',
    searchText: query,
    sortTimestamp: 0,
    timestamps: { viewedAt: undefined, updatedAt: undefined },
    query,
    category,
  };
}

function makeAskAiItem(query: string): AskAiItem {
  return {
    id: `ask-ai:${query}`,
    kind: 'ask-ai',
    bucket: 'ask-ai',
    searchText: query,
    sortTimestamp: 0,
    timestamps: { viewedAt: undefined, updatedAt: undefined },
    query,
  };
}

function commandKey(command: CommandWithInfo): string {
  const description = inEnglish(() =>
    typeof command.description === 'function'
      ? command.description()
      : command.description
  );
  return description.replaceAll(' ', '-');
}

/**
 * Helper to convert commands to CommandItem format.
 * Deduplicates commands by description since commands with multiple hotkeys
 * (e.g., ['delete', 'backspace']) appear multiple times in the command list.
 */
function commandsToItems(
  commands: CommandWithInfo[],
  options?: {
    displayHotkey?: (command: CommandWithInfo) => string | undefined;
    displayHotkeySequence?: (
      command: CommandWithInfo
    ) => DisplayHotkeyStep[] | undefined;
    hideHotkey?: (command: CommandWithInfo) => boolean;
  }
): CommandItem[] {
  const seen = new Set<string>();
  const dedupedCommands = commands.filter((command) => {
    const id = commandKey(command);
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });

  const items = dedupedCommands.map((command): CommandItem => {
    const description =
      typeof command.description === 'function'
        ? command.description()
        : command.description;
    const tags = command.tags?.join(' ') ?? '';
    const keywords = command.keywords?.join(' ') ?? '';
    // Persisted recency keys stay English so they survive a language change.
    const id = `command-${commandKey(command)}`;
    const lastUsedAt = getCommandLastUsedAt(id);

    return {
      id,
      kind: 'command',
      bucket: 'command',
      searchText: [tags, keywords, description].filter(Boolean).join(' '),
      sortTimestamp: lastUsedAt?.getTime() ?? 0,
      timestamps: { viewedAt: lastUsedAt, updatedAt: lastUsedAt },
      data: command,
      displayHotkey: options?.displayHotkey?.(command),
      displayHotkeySequence: options?.displayHotkeySequence?.(command),
      hideHotkey: options?.hideHotkey?.(command),
    };
  });

  return items.sort((a, b) => b.sortTimestamp - a.sortTimestamp);
}

function commandDisplayStep(
  command: CommandWithInfo
): DisplayHotkeyStep | null {
  if (command.hotkeyToken) return { token: command.hotkeyToken };
  const hotkey = command.hotkeys?.[0];
  return hotkey ? { shortcut: hotkey } : null;
}

function nestedCommandScopeDisplaySequence(command: CommandWithInfo) {
  const scope = hotkeyScopeTree.get(command.scopeId);
  const activationKey =
    scope?.type === 'command' ? scope.activationKeys?.[0] : undefined;
  const childStep = commandDisplayStep(command);

  if (!activationKey || !childStep) return undefined;

  return [{ shortcut: activationKey }, childStep];
}

function getSurfacedNestedCommands(commands: CommandWithInfo[]) {
  return commands.flatMap((command) => {
    if (!command.surfaceNestedCommands || !command.activateCommandScopeId) {
      return [];
    }

    const parentStep = commandDisplayStep(command);
    if (!parentStep) return [];

    return getActiveCommandsFromScope(command.activateCommandScopeId, {
      sortByScopeLevel: false,
      hideShadowedCommands: false,
      hideCommandsWithoutHotkeys: false,
      limitToCurrentScope: true,
      ignoreInputFocused: true,
    }).map((nestedCommand) => ({
      command: nestedCommand,
      displayHotkeySequence: [
        parentStep,
        commandDisplayStep(nestedCommand),
      ].filter((step): step is DisplayHotkeyStep => step !== null),
    }));
  });
}

/**
 * Convert active hotkey commands to QuickAccessItem format.
 *
 * IMPORTANT: We capture commands at call time (outside createMemo) to match
 * the old Konsole behavior. This ensures commands are captured from the
 * previous scope BEFORE the command menu's scope becomes active. Otherwise,
 * selection modification commands (delete, mark done, etc.) would be filtered
 * out because their conditions check the soup's selection state.
 */
function useCommandsList(
  commandScopeCommands: Accessor<CommandWithInfo[]>
): () => CommandItem[] {
  const availableItems = (
    commands: CommandWithInfo[],
    options?: Parameters<typeof commandsToItems>[1]
  ) => commandsToItems(commands, options);
  const scopeId = activeScope() ?? '';
  const capturedCommands = getActiveCommandsFromScope(scopeId, {
    sortByScopeLevel: false,
    hideShadowedCommands: false,
    hideCommandsWithoutHotkeys: false,
    ignoreInputFocused: true,
  });
  const goToCommands = getActiveCommandsFromScope(GO_TO_COMMAND_SCOPE, {
    sortByScopeLevel: false,
    hideShadowedCommands: false,
    hideCommandsWithoutHotkeys: false,
    limitToCurrentScope: true,
    ignoreInputFocused: true,
  });
  // The command each go-to letter runs: a focused view's letter runs before
  // the app's, which then shows no keys.
  const goToKeyOwners = new Map<ValidHotkey, CommandWithInfo>();
  for (const command of [...goToCommands].sort(
    (a, b) => (b.handlerPriority ?? 0) - (a.handlerPriority ?? 0)
  )) {
    for (const hotkey of command.hotkeys ?? []) {
      if (!goToKeyOwners.has(hotkey)) goToKeyOwners.set(hotkey, command);
    }
  }
  const ownGoToKey = (command: CommandWithInfo) =>
    command.hotkeys?.find((key) => goToKeyOwners.get(key) === command);

  return createMemo(() => {
    // If we're in a command scope (multi-stage command), show those commands instead
    const scopeCommands = commandScopeCommands();
    if (scopeCommands.length > 0) {
      return availableItems(scopeCommands, {
        displayHotkeySequence: nestedCommandScopeDisplaySequence,
      });
    }

    // If in entity action mode, filter to only show selection modification commands
    if (CommandState.isEntityActionMode()) {
      const selectionCommands = capturedCommands.filter((command) =>
        command.tags?.includes(HotkeyTags.SelectionModification)
      );
      return availableItems(selectionCommands);
    }

    // Include sidebar go-to commands in the main command menu with their
    // leader-key sequence rendered as a display-only shortcut.
    const surfacedNestedCommands = getSurfacedNestedCommands(capturedCommands);
    const surfacedHotkeySequences = new Map(
      surfacedNestedCommands.map((item) => [
        item.command,
        item.displayHotkeySequence,
      ])
    );

    return [
      ...availableItems(
        [
          ...capturedCommands,
          ...surfacedNestedCommands.map((item) => item.command),
        ],
        {
          displayHotkeySequence: (command) =>
            surfacedHotkeySequences.get(command),
        }
      ),
      ...availableItems(goToCommands, {
        displayHotkeySequence: (command) => {
          const hotkey = ownGoToKey(command);
          return hotkey
            ? [{ shortcut: GO_TO_LEADER_KEY }, { shortcut: hotkey }]
            : undefined;
        },
        hideHotkey: (command) =>
          Boolean(command.hotkeys?.length) && !ownGoToKey(command),
      }),
    ];
  });
}

export function useCommandItems(
  query: () => string,
  categoryFilter: () => CategoryFilter,
  options?: {
    showSearchRow?: boolean;
    /**
     * Source of multi-stage command-scope commands. Defaults to the desktop
     * command menu state.
     */
    commandScopeCommands?: Accessor<CommandWithInfo[]>;
    /** Whether this menu should drive cache-backed Quick Access search. */
    searchActive?: Accessor<boolean>;
    /** Finds CRM contacts for typed People and All queries. */
    contactDiscovery?: (
      search: Accessor<string>,
      active: Accessor<boolean>
    ) => CommandContactSource;
    /** Names from the search service while the cache isn't answering. */
    serviceSearch?: CommandServiceSearch;
  }
) {
  const showSearchRow = options?.showSearchRow ?? true;
  const commandScopeCommands =
    options?.commandScopeCommands ?? CommandState.commandScopeCommands;
  const commands = useCommandsList(commandScopeCommands);
  const entityEnabled = () =>
    options?.searchActive?.() === true &&
    commandScopeCommands().length === 0 &&
    !CommandState.isEntityActionMode();
  // `#name` searches Channels for the name, from All as from Channels; the
  // search row keeps the text as typed.
  const channelName = () => {
    const category = categoryFilter();
    if (category !== 'all' && category !== 'channels') return undefined;
    return channelNameQuery(query());
  };
  const nameQuery = () => channelName() ?? query();
  const listCategory = (): CategoryFilter =>
    channelName() === undefined ? categoryFilter() : 'channels';
  const entities = useEntitySearch(nameQuery, listCategory, {
    enabled: entityEnabled,
    excludeEmails: true,
    contactDiscovery: options?.contactDiscovery,
    serviceSearch: options?.serviceSearch,
  });
  const categoryItems = (): CommandMenuItem[] => {
    if (
      commandScopeCommands().length > 0 ||
      CommandState.isEntityActionMode() ||
      listCategory() === 'commands'
    )
      return commands();
    if (listCategory() === 'all')
      return entities.withDiscovery(
        mergeSortedArrays<CommandMenuItem>(
          entities.cachedItems(),
          commands(),
          (a, b) => b.sortTimestamp - a.sortTimestamp
        )
      );
    const items = entities.items();
    return [
      ...items,
      ...(listCategory() === 'projects' ? [newProjectCommand] : []),
    ];
  };
  const rankInput = createMemo(categoryItems, undefined, {
    equals: sameRankInput,
  });
  const rankItems = entities.rankItems;

  const shouldShowSearchRow = (q: string) => {
    if (!showSearchRow) return false;
    if (!q.trim()) return false;
    if (commandScopeCommands().length > 0) return false;
    if (CommandState.isEntityActionMode()) return false;
    return SEARCHABLE_CATEGORIES.has(categoryFilter());
  };

  const filteredItems = createMemo(() => {
    const q = query();
    if (
      !q.trim() &&
      listCategory() === 'all' &&
      commandScopeCommands().length === 0 &&
      !CommandState.isEntityActionMode()
    ) {
      return emptyQueryItems(
        quickActionItems(commands()),
        entities.cachedItems()
      );
    }
    const ranked = rankItems(rankInput(), nameQuery());

    if (
      q.trim().length <= SHORT_QUERY_LENGTH &&
      listCategory() === 'all' &&
      commandScopeCommands().length === 0 &&
      !CommandState.isEntityActionMode()
    ) {
      const trimmedQuery = q.trim();
      // Only commands whose label or keywords have a word starting with the
      // query lead; one matching inside a word ("out" in "Go to Routines")
      // keeps its ranked place. Scripts without spaces have no such words.
      const anyMatch = UNSPACED_SCRIPT.test(trimmedQuery);
      const topCommands = ranked
        .filter(
          (item) =>
            isCommandItem(item) &&
            (anyMatch || startsWordsOf(item.searchText, trimmedQuery))
        )
        .slice(0, 3);

      if (!trimmedQuery || topCommands.length > 0) {
        const topCommandIds = new Set(topCommands.map((item) => item.id));
        const rest = ranked.filter((item) => !topCommandIds.has(item.id));

        return [
          ...(trimmedQuery && showSearchRow
            ? [makeSearchItem(q, categoryFilter())]
            : []),
          ...topCommands,
          ...rest,
        ];
      }
    }

    if (shouldShowSearchRow(q)) {
      // With no direct results the menu would only offer search, so also
      // offer handing the query to AI.
      if (ranked.length === 0) {
        return [makeSearchItem(q, categoryFilter()), makeAskAiItem(q)];
      }
      return [makeSearchItem(q, categoryFilter()), ...ranked];
    }

    return ranked;
  });

  return {
    items: filteredItems,
    isLoadingEntities: entities.isLoadingEntities,
    isSearchingEntities: entities.isSearchingEntities,
    isSettling: entities.isSettling,
    pagination: entities.pagination,
  };
}

export type { AskAiItem, CommandMenuItem, HeaderItem, SearchItem, UserItem };
export {
  isAskAiItem,
  isCommandItem,
  isEntityItem,
  isHeaderItem,
  isSearchItem,
  isUserItem,
};
