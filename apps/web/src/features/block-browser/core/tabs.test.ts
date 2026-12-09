import { describe, expect, it } from 'vitest';
import {
  addTab,
  closeTab,
  hostOf,
  newTab,
  openInTab,
  selectTab,
  startTabs,
  tabLabel,
  updatePage,
  webTab,
} from './tabs';

const three = () =>
  addTab(
    addTab(
      startTabs(webTab('a', 'https://a.test/')),
      webTab('b', 'https://b.test/')
    ),
    webTab('c', 'https://c.test/')
  );

describe('browser panel tabs', () => {
  it('shows a tab as soon as it is added, at the end of the row', () => {
    const state = addTab(three(), newTab('n'));
    expect(state.tabs.map((tab) => tab.key)).toEqual(['a', 'b', 'c', 'n']);
    expect(state.active).toBe('n');
  });

  it('closing the shown tab shows its right neighbour, else its left one', () => {
    const middle = closeTab(selectTab(three(), 'b'), 'b');
    expect(middle?.active).toBe('c');
    const last = closeTab(three(), 'c');
    expect(last?.active).toBe('b');
  });

  it('closing a background tab keeps the shown one', () => {
    const state = closeTab(three(), 'a');
    expect(state?.active).toBe('c');
    expect(state?.tabs.map((tab) => tab.key)).toEqual(['b', 'c']);
  });

  it('closing the last tab closes the panel', () => {
    expect(closeTab(startTabs(newTab('n')), 'n')).toBeUndefined();
  });

  it('a new tab becomes a page in the same place', () => {
    const state = openInTab(
      addTab(selectTab(three(), 'a'), newTab('n')),
      'n',
      'page-1',
      'https://d.test/'
    );
    expect(state.tabs[3]).toMatchObject({
      key: 'n',
      kind: 'web',
      nativeId: 'page-1',
      url: 'https://d.test/',
    });
    expect(state.active).toBe('n');
  });

  it('follows its page, and changes nothing when nothing changed', () => {
    const state = three();
    const titled = updatePage(state, 'b', { title: 'Docs' });
    expect(tabLabel(titled.tabs[1])).toBe('Docs');
    expect(updatePage(titled, 'b', { title: 'Docs' })).toBe(titled);
  });

  it('labels a page by title, else host; a new tab has no page label', () => {
    expect(tabLabel(webTab('x', 'https://app.lojistic.com/a?b=1'))).toBe(
      'app.lojistic.com'
    );
    expect(tabLabel(newTab('n'))).toBeUndefined();
    expect(hostOf('not a url')).toBe('');
  });
});
