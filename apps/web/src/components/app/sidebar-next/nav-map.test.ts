import { describe, expect, it } from 'vitest';
import { SIDEBAR_NEXT_NAV_ITEMS } from './nav-items';
import {
  DESKTOP_MERGED_RAIL_IDS,
  desktopRailSectionOf,
  NAV_DOCK_IDS,
  NAV_RAIL_IDS,
  NAV_SECTIONS,
  navBackTarget,
  navPage,
  navSectionOf,
} from './nav-map';
import { DEFAULT_HIDDEN_IDS } from './use-sidebar-prefs';

describe('nav map', () => {
  it('puts the five sections on the rail and Profile last in the dock', () => {
    expect(NAV_RAIL_IDS).toEqual([
      'home',
      'tasks',
      'explore',
      'channels',
      'documents',
    ]);
    expect(NAV_DOCK_IDS.at(-1)).toBe('settings');
  });

  it('keeps every Macro destination: on the rail or in More, inside a section', () => {
    for (const item of SIDEBAR_NEXT_NAV_ITEMS) {
      const onRail = NAV_RAIL_IDS.includes(item.id);
      expect(onRail || DEFAULT_HIDDEN_IDS.includes(item.id)).toBe(true);
      expect(navSectionOf(item.id), item.id).toBeDefined();
    }
  });

  it('folds quewd (the task list) into Home on the desktop rail, and lights Home for it', () => {
    expect(DESKTOP_MERGED_RAIL_IDS).toEqual(['tasks']);
    expect(desktopRailSectionOf('tasks')).toBe('home');
    expect(desktopRailSectionOf('task')).toBe('home');
    expect(desktopRailSectionOf('explore')).toBe('explore');
    // The phone keeps quewd its own tab.
    expect(navSectionOf('tasks')).toBe('quew');
  });

  it('lists each page in one section only', () => {
    const pages = NAV_SECTIONS.flatMap((section) => section.pages);
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('opens a task with its own panel and goes Back to Quew', () => {
    expect(navPage('task')).toEqual({
      section: 'quew',
      panel: 'details-sticky',
      back: 'tasks',
    });
    expect(navBackTarget('tasks')).toBeUndefined();
    expect(navSectionOf('notifications')).toBe('messages');
  });

  it('gives Routines a Back parent without lighting a rail button', () => {
    expect(navBackTarget('routines')).toBe('agents');
    expect(navBackTarget('routine')).toBe('routines');
    expect(navSectionOf('routines')).toBeUndefined();
    expect(navSectionOf('routine')).toBeUndefined();
  });
});

describe('nav map search', () => {
  it('lights no rail button on Search', () => {
    expect(navSectionOf('search')).toBeUndefined();
    for (const section of NAV_SECTIONS) {
      expect(section.pages, section.id).not.toContain('search');
    }
  });
});

describe('nav map items', () => {
  it('keeps Drive folders in Assets and task projects in Quew', () => {
    expect(navPage('project')).toMatchObject({
      section: 'assets',
      back: 'documents',
    });
    expect(navPage('initiative')).toMatchObject({
      section: 'quew',
      back: 'tasks',
    });
  });
});
