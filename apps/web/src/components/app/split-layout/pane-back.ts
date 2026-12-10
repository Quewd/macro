import { routineContent } from '@app/features/routines/routine-navigation';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { navBackTarget } from '../sidebar-next/nav-map';
import type { SplitContent, SplitHandle } from './layoutManager';
import { projectBackFallback } from './project-back-navigation';

/** Where Back goes when a pane has no history: its parent in the nav map. */
export function splitBackFallback(
  content: SplitContent
): SplitContent | undefined {
  if (content.type === 'agent' || (isTouchDevice() && content.type === 'chat'))
    return { type: 'component', id: 'agents' };
  if (isTouchDevice()) {
    const project = projectBackFallback(content);
    if (project) return project;
  }
  // A routine (or New routine) sits under the routines list.
  if (
    content.type === 'component' &&
    content.id === 'routines' &&
    typeof content.params?.routineId === 'string'
  )
    return routineContent();
  // A cold link to an item goes Back to its section's page (the nav map).
  const back = navBackTarget(
    content.type === 'component' ? content.id : content.type
  );
  return back ? { type: 'component', id: back } : undefined;
}

/** A page's own parent: a place to open, or a route to navigate to. */
export type PaneParent = SplitContent | (() => void);

/**
 * The shared Back for one pane: its history first, else its parent (the
 * page's own sub-page parent, or the nav map's). Returns whether it moved.
 */
export function paneGoBack(
  handle: Pick<SplitHandle, 'canGoBack' | 'goBack' | 'content' | 'replace'>,
  parent?: PaneParent
): boolean {
  if (handle.canGoBack()) {
    handle.goBack();
    return true;
  }
  const next = parent ?? splitBackFallback(handle.content());
  if (!next) return false;
  if (typeof next === 'function') next();
  else handle.replace({ next, mergeHistory: true });
  return true;
}
