/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import { revealExploreItem } from './explore-home';

describe('revealExploreItem', () => {
  it('scrolls to and focuses the item the visitor picked', () => {
    const root = document.createElement('main');
    root.innerHTML =
      '<a data-explore-href="https://quewd.com/portfolio?a=1">x</a><a href="https://quewd.com/studio" data-explore-href="https://quewd.com/studio">y</a>';
    const target = root.querySelectorAll('a')[1] as HTMLElement;
    target.scrollIntoView = vi.fn();
    document.body.appendChild(root);
    expect(revealExploreItem(root, 'https://quewd.com/studio')).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
    root.remove();
  });

  it('does nothing when the item is gone', () => {
    const root = document.createElement('main');
    expect(revealExploreItem(root, 'https://quewd.com/studio')).toBe(false);
  });
});
