import { fireAndForget } from '@core/util/fireAndForget';
import { isDesktopPlatform } from '@core/util/platform';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { onCleanup } from 'solid-js';
import { z } from 'zod';

/**
 * Emitted by the native app menu (`tauri/src-tauri/src/desktop/app_menu.rs`)
 * with `{ id }` to the focused window; keep the names in sync. A menu
 * accelerator takes the key before the page sees it, so each item runs the
 * same action as its page hotkey here rather than relying on that hotkey.
 */
export const DESKTOP_MENU_COMMAND_EVENT = 'desktop-menu-command';
const SURFACE = 'desktop-menu-command';

export const DESKTOP_MENU_COMMAND_IDS = [
  'settings',
  'new-chat',
  'new-tab',
  'toggle-sidebar',
  'back',
  'forward',
  'zoom-reset',
  'zoom-in',
  'zoom-out',
  'shortcuts',
  'check-updates',
] as const;

export type DesktopMenuCommandId = (typeof DESKTOP_MENU_COMMAND_IDS)[number];

export type DesktopMenuActions = Record<DesktopMenuCommandId, () => void>;

const payloadSchema = z.object({ id: z.enum(DESKTOP_MENU_COMMAND_IDS) });

/**
 * Runs the action for a menu payload. Unknown ids (a newer native menu than
 * this page) are ignored. Returns whether an action ran.
 */
export function runDesktopMenuCommand(
  payload: unknown,
  actions: DesktopMenuActions
): boolean {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return false;
  actions[parsed.data.id]();
  return true;
}

/** Listens for native menu commands in the desktop app; mount once. */
export function useDesktopMenuCommands(actions: DesktopMenuActions): void {
  if (!isDesktopPlatform()) return;

  const unlisten = getCurrentWebviewWindow().listen<unknown>(
    DESKTOP_MENU_COMMAND_EVENT,
    (event) => {
      runDesktopMenuCommand(event.payload, actions);
    }
  );
  onCleanup(() => fireAndForget(stopListening(unlisten), SURFACE));
}

async function stopListening(unlisten: Promise<UnlistenFn>): Promise<void> {
  const stop = await unlisten;
  // UnlistenFn returns the unlisten IPC promise despite its void type.
  fireAndForget(stop(), SURFACE);
}
