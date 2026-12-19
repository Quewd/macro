import { createRoot } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createConnectionsViewState } from './view-state';

describe('connections view state', () => {
  it('keeps the page and tab while a provider page is open', () => {
    createRoot((dispose) => {
      const view = createConnectionsViewState();
      view.setTab('mcps');
      view.setPage('browse');
      view.setBrowseTab('skills');
      view.openProvider('slack');
      view.closeProvider();
      expect([view.page(), view.tab(), view.browseTab()]).toEqual([
        'browse',
        'mcps',
        'skills',
      ]);
      dispose();
    });
  });
});
