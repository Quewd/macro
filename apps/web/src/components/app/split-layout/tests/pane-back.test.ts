import { routineContent } from '@app/features/routines/routine-navigation';
import { describe, expect, it, vi } from 'vitest';
import type { SplitContent } from '../layoutManager';
import { paneGoBack, splitBackFallback } from '../pane-back';

function pane(content: SplitContent, history = false) {
  return {
    canGoBack: vi.fn(() => history),
    goBack: vi.fn(),
    content: () => content,
    replace: vi.fn(),
  };
}

describe('paneGoBack', () => {
  it('steps back through the pane history first, even on desktop', () => {
    const handle = pane(routineContent('routine-1'), true);
    expect(paneGoBack(handle)).toBe(true);
    expect(handle.goBack).toHaveBeenCalledOnce();
    expect(handle.replace).not.toHaveBeenCalled();
  });

  it('sends a deep-linked routine to the routines list', () => {
    const handle = pane(routineContent('routine-1'));
    expect(paneGoBack(handle)).toBe(true);
    expect(handle.replace).toHaveBeenCalledWith({
      next: routineContent(),
      mergeHistory: true,
    });
  });

  it('sends New routine to the routines list', () => {
    expect(splitBackFallback(routineContent('new'))).toEqual(routineContent());
  });

  it('sends a standalone routine block to the routines list', () => {
    expect(splitBackFallback({ type: 'routine', id: 'routine-1' })).toEqual({
      type: 'component',
      id: 'routines',
    });
  });

  it('sends the deep-linked routines list to the Quew workspace', () => {
    const handle = pane(routineContent());
    expect(paneGoBack(handle)).toBe(true);
    expect(handle.replace).toHaveBeenCalledWith({
      next: { type: 'component', id: 'agents' },
      mergeHistory: true,
    });
  });

  it("uses the page's own parent over the nav map", () => {
    const handle = pane({ type: 'component', id: 'agents' });
    const parent: SplitContent = { type: 'component', id: 'agents' };
    expect(paneGoBack(handle, parent)).toBe(true);
    expect(handle.replace).toHaveBeenCalledWith({
      next: parent,
      mergeHistory: true,
    });
  });

  it('runs a route parent when there is no history', () => {
    const handle = pane({ type: 'component', id: 'calendar' });
    const toCalendar = vi.fn();
    expect(paneGoBack(handle, toCalendar)).toBe(true);
    expect(toCalendar).toHaveBeenCalledOnce();
    expect(handle.replace).not.toHaveBeenCalled();
  });

  it('stays put on a section page with no history and no parent', () => {
    const handle = pane({ type: 'component', id: 'agents' });
    expect(paneGoBack(handle)).toBe(false);
    expect(handle.replace).not.toHaveBeenCalled();
  });
});
