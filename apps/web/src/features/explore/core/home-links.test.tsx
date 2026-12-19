import { appRoutesManifest } from '@app/features/agent-navigation/tests/app-routes';
import { decodePanes } from '@app/lib/split-router';
import { describe, expect, it } from 'vitest';
import { groupViewAllHref, HOME_LINKS, isSitePath } from './explore-model';

const routes = appRoutesManifest();
const page = (href: string) => {
  const url = new URL(href, 'https://quewd.com/app/');
  return decodePanes(routes, {
    path: url.pathname,
    search: url.search,
    hash: '',
  }).panes[0]?.entry.location.route.matches.at(-1)?.id;
};

// Site audit 12-18: "View all", "Explore more" and "Message us" led to old
// quewd.com pages V2 does not have, and so back to the app's home.
describe('the home page links', () => {
  const links = { ...HOME_LINKS, shortsViewAll: groupViewAllHref('shorts') };
  it.each(Object.entries(links))('%s opens a V2 page in place', (_, href) => {
    expect(isSitePath(href)).toBe(true);
    expect(page(href)).not.toBe('page-not-found');
    expect(page(href)).not.toBe('base');
  });
});
