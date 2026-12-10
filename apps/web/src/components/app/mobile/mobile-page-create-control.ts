import type { MobileNavViewId } from './mobile-nav-views';

/**
 * Which create control a phone page shows above its chrome. Home and Calendar
 * get their menu; another page gets a button only when it creates its own
 * thing (a task, an email), as ChatGPT and Claude do. Pages with nothing to
 * create (Notifications, Explore, Search, Settings, Q) show none, rather than
 * a generic New that covers their last row.
 */
export function pageCreateControl(
  view: MobileNavViewId | undefined,
  hasViewAction: boolean
): 'menu' | 'button' | undefined {
  if (view === 'agents') return undefined;
  if (view === 'home' || view === 'calendar') return 'menu';
  return hasViewAction ? 'button' : undefined;
}
