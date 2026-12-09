import { describe, expect, it } from 'vitest';
import {
  dismissTaskHeaderPopover,
  groupTaskLinks,
  interactOutsideTaskHeader,
  pressTaskHeaderItem,
  TASK_MENU_SHORTCUTS,
  type TaskHeaderRowItem,
  type TaskHeaderRowState,
  taskMenuRowForKey,
} from './task-header-row-state';

const CLOSED: TaskHeaderRowState = { panelOpen: false };
const ITEMS: TaskHeaderRowItem[] = ['menu', 'share', 'list', 'panel'];

function isOpen(state: TaskHeaderRowState, item: TaskHeaderRowItem) {
  return item === 'panel' ? state.panelOpen : state.popover === item;
}

describe('task header icon row', () => {
  it('opens each icon on the first click and closes it on the second', () => {
    for (const item of ITEMS) {
      const opened = pressTaskHeaderItem(CLOSED, item);
      expect(isOpen(opened, item)).toBe(true);
      const closed = pressTaskHeaderItem(opened, item);
      expect(closed).toEqual(CLOSED);
    }
  });

  it('keeps a popover or the panel open through any outside click', () => {
    for (const item of ITEMS) {
      let state = pressTaskHeaderItem(CLOSED, item);
      for (let i = 0; i < 5; i++) state = interactOutsideTaskHeader(state);
      expect(isOpen(state, item)).toBe(true);
    }
  });

  it('switches between the three popovers, one open at a time', () => {
    const popovers: TaskHeaderRowItem[] = ['menu', 'share', 'list'];
    for (const from of popovers) {
      for (const to of popovers) {
        if (from === to) continue;
        const state = pressTaskHeaderItem(
          pressTaskHeaderItem(CLOSED, from),
          to
        );
        expect(state).toEqual({ popover: to, panelOpen: false });
      }
    }
  });

  it('keeps the side panel open while popovers open, switch and close', () => {
    let state = pressTaskHeaderItem(CLOSED, 'panel');
    for (const item of ['menu', 'share', 'list', 'list'] as const) {
      state = pressTaskHeaderItem(state, item);
      expect(state.panelOpen).toBe(true);
    }
    state = dismissTaskHeaderPopover(pressTaskHeaderItem(state, 'menu'));
    expect(state).toEqual({ panelOpen: true });
    // Only the panel icon closes it, and that leaves an open popover alone.
    const withMenu = pressTaskHeaderItem(state, 'menu');
    expect(pressTaskHeaderItem(withMenu, 'panel')).toEqual({
      popover: 'menu',
      panelOpen: false,
    });
  });

  it('closes a popover on Escape and keeps the panel as it was', () => {
    const menu = pressTaskHeaderItem(CLOSED, 'menu');
    expect(dismissTaskHeaderPopover(menu)).toEqual(CLOSED);
    const panel = pressTaskHeaderItem(CLOSED, 'panel');
    expect(dismissTaskHeaderPopover(panel)).toEqual(panel);
  });

  it('maps plain letters to menu rows and ignores modified keys', () => {
    expect(taskMenuRowForKey({ key: 'r' })).toBe('rename');
    expect(taskMenuRowForKey({ key: 'W' })).toBe('openInNewWindow');
    expect(taskMenuRowForKey({ key: 'q' })).toBe('askQuewd');
    expect(taskMenuRowForKey({ key: 'r', metaKey: true })).toBeUndefined();
    expect(taskMenuRowForKey({ key: 'Enter' })).toBeUndefined();
    expect(taskMenuRowForKey({ key: 'z' })).toBeUndefined();
    const letters = Object.values(TASK_MENU_SHORTCUTS);
    expect(new Set(letters).size).toBe(letters.length);
  });
});

describe('task list popover sections', () => {
  it('puts agent references under Agents and the rest under Sources', () => {
    const items = [
      { id: 1, link: { kind: 'generic', sourceType: 'agent_session' } },
      { id: 2, link: { kind: 'generic', sourceType: 'document' } },
      { id: 3, link: { kind: 'channel', channelName: 'launch' } },
      { id: 4, link: { kind: 'channel', channelName: null } },
      { id: 5, link: { kind: 'comment', parentType: 'call' } },
      { id: 6, link: { kind: 'generic', sourceType: 'chat' } },
    ] as const;
    const grouped = groupTaskLinks(items);
    expect(grouped.agents.map((item) => item.id)).toEqual([1, 6]);
    expect(grouped.sources.map((item) => item.id)).toEqual([2, 3, 4, 5]);
    expect(groupTaskLinks([])).toEqual({ agents: [], sources: [] });
  });
});
