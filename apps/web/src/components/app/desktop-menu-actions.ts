import { fireAndForget } from '@core/util/fireAndForget';
import { isDesktopPlatform } from '@core/util/platform';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { onCleanup } from 'solid-js';
import { z } from 'zod';

/**
 * Sent by the Quewd items of the macOS menu bar (`app_menu.rs` in
 * `tauri/src-tauri/src/desktop/`); keep the event and action names in sync.
 */
export const MENU_ACTION_EVENT = 'desktop-menu-action';
const SURFACE = 'desktop-menu-action';

const MENU_ACTION = z.enum([
  'new-chat',
  'search',
  'settings',
  'toggle-sidebar',
  'back',
  'forward',
  'keyboard-shortcuts',
]);

export type MenuAction = z.infer<typeof MENU_ACTION>;
export type MenuActionHandlers = Record<MenuAction, () => void>;

/**
 * Runs the handler for a menu bar payload. Returns false for a payload this
 * build does not know (a newer native menu than the loaded web bundle).
 */
export function runMenuAction(
  payload: unknown,
  handlers: MenuActionHandlers
): boolean {
  const action = MENU_ACTION.safeParse(payload);
  if (!action.success) return false;
  handlers[action.data]();
  return true;
}

/** Carries out the Quewd items of the native menu bar in this window. */
export function useDesktopMenuActions(handlers: MenuActionHandlers): void {
  if (!isDesktopPlatform()) return;

  const window = getCurrentWebviewWindow();
  const unlisten = window.listen<unknown>(MENU_ACTION_EVENT, (event) => {
    runMenuAction(event.payload, handlers);
  });
  onCleanup(() => fireAndForget(stopListening(unlisten), SURFACE));
}

async function stopListening(unlisten: Promise<UnlistenFn>): Promise<void> {
  const stop = await unlisten;
  // UnlistenFn returns the unlisten IPC promise despite its void type.
  fireAndForget(stop(), SURFACE);
}
