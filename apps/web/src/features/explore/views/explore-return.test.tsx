/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import { exploreItemKey } from '../core/explore-access';
import { revealExploreItem } from './explore-home';

const STUDIO = 'https://quewd.com/studio';

describe('revealExploreItem', () => {
  it('scrolls to and focuses the item the visitor picked', () => {
    const root = document.createElement('main');
    root.innerHTML = `<a data-explore-href="https://quewd.com/portfolio?a=1">x</a><a href="${STUDIO}" data-explore-href="${STUDIO}">y</a>`;
    const target = root.querySelectorAll('a')[1] as HTMLElement;
    target.scrollIntoView = vi.fn();
    document.body.appendChild(root);
    expect(revealExploreItem(root, exploreItemKey(STUDIO, 0))).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
    root.remove();
  });

  it('tells apart two items that open the same page', () => {
    const root = document.createElement('main');
    root.innerHTML = `<a href="${STUDIO}" data-explore-href="${STUDIO}">first</a><a href="${STUDIO}" data-explore-href="${STUDIO}">second</a>`;
    const [first, second] = Array.from(root.querySelectorAll('a'));
    for (const link of [first, second]) link.scrollIntoView = vi.fn();
    document.body.appendChild(root);
    expect(revealExploreItem(root, exploreItemKey(STUDIO, 1))).toBe(true);
    expect(document.activeElement).toBe(second);
    expect(first.scrollIntoView).not.toHaveBeenCalled();
    root.remove();
  });

  it('does nothing when the item is gone', () => {
    const root = document.createElement('main');
    expect(revealExploreItem(root, exploreItemKey(STUDIO, 0))).toBe(false);
  });
});
