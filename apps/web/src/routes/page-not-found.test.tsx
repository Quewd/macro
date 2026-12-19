import { appRoutesManifest } from '@app/features/agent-navigation/tests/app-routes';
import { decodePane, decodePanes } from '@app/lib/split-router';
import { describe, expect, it } from 'vitest';

const routes = appRoutesManifest();
const shown = (path: string) =>
  decodePanes(routes, { path, search: '', hash: '' }).panes.map((pane) =>
    pane.entry.location.route.matches.map((match) => match.id)
  );

// Site audit 12-18: an unknown quewd.com address went to the app's home
// without a word. It shows a 404 page now, signed in or out.
describe('an address nothing handles', () => {
  it('shows the 404 page, not the home view', () => {
    expect(shown('/does-not-exist-audit')).toEqual([['page-not-found']]);
    expect(shown('/connect')).toEqual([['page-not-found']]);
    expect(shown('/explore/everything')).toEqual([['page-not-found']]);
  });

  it('leaves real pages, the home address and in-app misses alone', () => {
    expect(shown('/')).toEqual([['base']]);
    expect(shown('/home')).toEqual([['app', 'view-home']]);
    expect(shown('/privacy')).toEqual([['public-site', 'public-privacy']]);
    // A later pane that matches nothing stays the in-app not-found view, and
    // old pair links still reach the legacy upgrade.
    expect(decodePane(routes, ['no-such-pane'])?.matches.at(-1)?.id).toBe(
      'not-found'
    );
  });
});
