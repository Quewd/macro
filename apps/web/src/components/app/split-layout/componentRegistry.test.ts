import * as routes from '@app/routes/routes';
import { sidebarContent } from '@components/app/app-sidebar/sidebar';
import { SIDEBAR_NEXT_NAV_ITEMS } from '@components/app/sidebar-next/nav-items';
import { expect, it } from 'vitest';
import { resolveComponent } from './componentRegistry';

// A split opened from the rail or `g` resolves its view by id before the
// router takes over; an id with no registration throws on that path.
it('registers every view the rail opens', () => {
  for (const item of SIDEBAR_NEXT_NAV_ITEMS) {
    const { id } = sidebarContent(item.id);
    expect(() => resolveComponent(id), id).not.toThrow();
  }
});

it('registers the native Calendar Settings destination with its own shell', () => {
  expect(resolveComponent('calendar-settings').initialMeta).toMatchObject({
    splitPanelLayout: 'composable',
  });
});

it('registers the native Calendar Search destination with its own shell', () => {
  expect(resolveComponent('calendar-search').initialMeta).toMatchObject({
    splitPanelLayout: 'composable',
  });
});
it('opens a restored New Home split', () => {
  expect(() => resolveComponent('new-home')).not.toThrow();
});

// The pane shell resolves a `view-` route's content by id on every render, so
// a page with a route but no registration shows the error screen.
it('registers every page that has a route of its own', () => {
  const ids = Object.values(routes)
    .map((route) => (route as { id?: unknown }).id)
    .filter((id) => typeof id === 'string' && id.startsWith('view-'))
    .map((id) => String(id).slice('view-'.length));
  expect(ids).toContain('orders');
  const missing = ids.filter((id) => {
    try {
      resolveComponent(id);
      return false;
    } catch {
      return true;
    }
  });
  expect(missing).toEqual([]);
});
