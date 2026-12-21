import { describe, expect, it } from 'vitest';
import { SIDEBAR_NEXT_NAV_ITEMS } from './nav-items';
import {
  lightsSidebarRow,
  NAV_DOCK_IDS,
  NAV_RAIL_IDS,
  NAV_SECTIONS,
  navBackTarget,
  navPage,
  navSectionOf,
} from './nav-map';
import { DEFAULT_HIDDEN_IDS } from './use-sidebar-prefs';

describe('nav map', () => {
  it('puts the six sections on the rail and Profile last in the dock', () => {
    expect(NAV_RAIL_IDS).toEqual([
      'home',
      'tasks',
      'explore',
      'quips',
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

  it('gives the task list its own row, lit for a task too', () => {
    expect(navSectionOf('tasks')).toBe('quew');
    expect(navSectionOf('task')).toBe('quew');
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
    expect(navBackTarget('teleprompter')).toBe('orders');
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

describe('lightsSidebarRow', () => {
  it('lights a row for its own page, its views and items opened in it', () => {
    expect(lightsSidebarRow('home', 'home')).toBe(true);
    expect(lightsSidebarRow('tasks', 'tasks')).toBe(true);
    expect(lightsSidebarRow('tasks', 'projects')).toBe(true);
    expect(lightsSidebarRow('tasks', 'task')).toBe(true);
    expect(lightsSidebarRow('channels', 'channel')).toBe(true);
    expect(lightsSidebarRow('documents', 'folders')).toBe(true);
    expect(lightsSidebarRow('documents', 'document')).toBe(true);
  });

  it('lights the row an opened item came from, and no other', () => {
    expect(lightsSidebarRow('mail', 'email')).toBe(true);
    expect(lightsSidebarRow('channels', 'email')).toBe(false);
    expect(lightsSidebarRow('companies', 'company')).toBe(true);
    expect(lightsSidebarRow('documents', 'company')).toBe(false);
  });

  it('lights no row for a page that has none (audit #5)', () => {
    for (const page of [
      'calendar',
      'booking-links',
      'activity',
      'recent',
      'for-you',
    ]) {
      expect(lightsSidebarRow('home', page)).toBe(false);
    }
    expect(lightsSidebarRow('documents', 'companies')).toBe(false);
    expect(lightsSidebarRow('documents', 'company')).toBe(false);
    expect(lightsSidebarRow('tasks', 'reviews')).toBe(false);
    expect(lightsSidebarRow('channels', 'mail')).toBe(false);
    const rails = [
      'home',
      'tasks',
      'explore',
      'quips',
      'channels',
      'documents',
    ];
    for (const page of ['orders', 'routines', 'search']) {
      expect(rails.some((rail) => lightsSidebarRow(rail, page))).toBe(false);
    }
  });
});
