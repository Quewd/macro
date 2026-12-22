import type { MobileNavViewId } from './mobile-nav-views';

/**
 * Which create control a phone page shows above its chrome. Home, Calendar and
 * Chat get their menu; another page gets a button only when it creates its own
 * thing (a task, an email), as ChatGPT and Claude do. Pages with nothing to
 * create (Notifications, Explore, Search, Settings, Q) show none, rather than
 * a generic New that covers their last row.
 */
export function pageCreateControl(
  view: MobileNavViewId | undefined,
  hasViewAction: boolean,
  isNotifications = false,
  /** The quewd. page offers Reminder beside Task (once reminders notify). */
  tasksMenu = false
): 'menu' | 'button' | undefined {
  // Notifications reports itself as Home (the dock's bell) but creates nothing.
  if (isNotifications) return undefined;
  if (view === 'agents') return undefined;
  // Assets floats its own New (folder, document, database, upload) above the
  // dock, so a second one here would stack on it.
  if (view === 'documents') return undefined;
  if (view === 'home' || view === 'calendar') return 'menu';
  // Chat starts a message or a channel, like the desktop Chat menu; New
  // channel is always there, so the menu shows even without a message action.
  if (view === 'channels') return 'menu';
  // The quewd. page makes a task or a reminder, as its desktop New menu does;
  // with only Task to offer it is a button.
  if (view === 'tasks' && hasViewAction && tasksMenu) return 'menu';
  return hasViewAction ? 'button' : undefined;
}
