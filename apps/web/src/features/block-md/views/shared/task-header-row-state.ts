/** The task header's icons, left to right. */
export type TaskHeaderRowItem = 'menu' | 'share' | 'list' | 'panel';
export type TaskHeaderPopover = Exclude<TaskHeaderRowItem, 'panel'>;

/**
 * The row's open popover (at most one) and its side panel. The panel is
 * independent: only its own icon opens or closes it.
 */
export type TaskHeaderRowState = {
  popover?: TaskHeaderPopover;
  panelOpen: boolean;
};

/**
 * A click on one of the row's icons: the same icon closes what it opened, a
 * different popover icon switches to its popover, and the panel icon toggles
 * only the panel.
 */
export function pressTaskHeaderItem(
  state: TaskHeaderRowState,
  item: TaskHeaderRowItem
): TaskHeaderRowState {
  if (item === 'panel') {
    return { popover: state.popover, panelOpen: !state.panelOpen };
  }
  if (state.popover === item) return { panelOpen: state.panelOpen };
  return { popover: item, panelOpen: state.panelOpen };
}

/** Escape, or choosing a row of a popover, closes that popover only. */
export function dismissTaskHeaderPopover(
  state: TaskHeaderRowState
): TaskHeaderRowState {
  return { panelOpen: state.panelOpen };
}

/**
 * A click or focus outside the row and its popovers changes nothing: what is
 * open stays open until its icon is clicked again.
 */
export function interactOutsideTaskHeader(
  state: TaskHeaderRowState
): TaskHeaderRowState {
  return state;
}

/**
 * What a popover's own open/close report means for the row: Kobalte reports
 * trigger clicks, Escape and row choices here.
 */
export function popoverOpenChange(
  state: TaskHeaderRowState,
  item: TaskHeaderPopover,
  open: boolean
): TaskHeaderRowState {
  if (open) {
    return state.popover === item ? state : pressTaskHeaderItem(state, item);
  }
  return state.popover === item ? dismissTaskHeaderPopover(state) : state;
}

/**
 * A row popover's `onInteractOutside`: an outside click or focus leaves it
 * open (`interactOutsideTaskHeader`), so only its icon closes it.
 */
export function keepTaskHeaderPopoverOpen(event: Event) {
  event.preventDefault();
}

/** The ⋯ menu's rows and their one-letter shortcuts, Codex-style. */
export const TASK_MENU_SHORTCUTS = {
  rename: 'R',
  pin: 'P',
  openInNewWindow: 'W',
  copy: 'C',
  timer: 'T',
  askQuewd: 'Q',
} as const;

export type TaskMenuRow = keyof typeof TASK_MENU_SHORTCUTS;

/** The ⋯ menu row a plain letter key picks, if any. */
export function taskMenuRowForKey(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}): TaskMenuRow | undefined {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key.length !== 1) return;
  const letter = event.key.toUpperCase();
  for (const [row, key] of Object.entries(TASK_MENU_SHORTCUTS)) {
    if (key === letter) return row as TaskMenuRow;
  }
}

/** A reference to the task, reduced to what the list popover shows. */
export type TaskLinkRef =
  | { kind: 'channel'; channelName?: string | null }
  | { kind: 'comment'; parentType: string }
  | { kind: 'generic'; sourceType: string };

/** Source types whose references come from an agent working on the task. */
const AGENT_SOURCE_TYPES = new Set(['chat', 'agent_session', 'agent']);

/**
 * The list popover's Agents and Sources: agent chats and sessions that link
 * the task, and every channel, comment, document or email that does. Items
 * keep their order; the view names each one.
 */
export function groupTaskLinks<T extends { link: TaskLinkRef }>(
  items: readonly T[]
): { agents: T[]; sources: T[] } {
  const agents: T[] = [];
  const sources: T[] = [];
  for (const item of items) {
    const ref = item.link;
    if (ref.kind === 'generic' && AGENT_SOURCE_TYPES.has(ref.sourceType)) {
      agents.push(item);
    } else {
      sources.push(item);
    }
  }
  return { agents, sources };
}
