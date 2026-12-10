import type { CreatableBlock } from '@app/features/command/types';
import { TOKENS } from '@core/hotkey/tokens';
import { createSignal } from 'solid-js';
import type { MobileNavViewId } from '../mobile-nav-views';

/**
 * Stand-ins for what the page create control reads from the signed-in shell:
 * the foreground page (set by the fixture's page switcher) and the launcher's
 * create entries an account has, Task among them.
 */
const [foregroundView, setView] = createSignal<MobileNavViewId | undefined>(
  'tasks'
);
const [isNotifications, setIsNotifications] = createSignal(false);
export const useForegroundMobileView = () => foregroundView;
export const useForegroundIsNotifications = () => isNotifications;

/** Shows a page as the shell reports it: Notifications as `home` (the bell). */
export function showPage(page: 'tasks' | 'notifications' | 'explore') {
  setIsNotifications(page === 'notifications');
  setView(page === 'notifications' ? 'home' : page);
}

const BLOCKS: CreatableBlock[] = [
  {
    label: 'Task',
    blockName: 'task',
    hotkeyToken: TOKENS.create.task,
    description: 'Task',
    keyDownHandler: () => true,
  },
];
export const useCreateMenuBlocks = () => () => BLOCKS;
export const setCreateMenuOpen = (_open: boolean) => {};
export const useOpenEventComposer = () => () => {};
export const openCalendarEventSplit = async () => {};
export const openCreateCompanyModal = () => {};
export const crmAccessAllowed = () => false;
