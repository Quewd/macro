import { createSignal } from 'solid-js';
import type { AgentsMode, ComposerMode } from '../core/mode';

/**
 * Chat or Code, chosen in the top-left view menu (as Codex's ChatGPT / Codex
 * switcher). One choice for the whole app: Home's composer, the Agents
 * composer and the menu's check all read it. Opens in Chat.
 */
const [sharedMode, setSharedMode] = createSignal<AgentsMode>('chat');

/** The app's composer mode, for surfaces outside a composer (the view menu). */
export const composerMode = sharedMode;

export function setComposerMode(mode: ComposerMode) {
  // Auto is no longer offered; a stale caller asking for it gets Chat.
  setSharedMode(mode === 'code' ? 'code' : 'chat');
}

/**
 * Whether a new-conversation composer starts chat agents (Chat) or coding
 * agents (Code). Every composer shares {@link composerMode}.
 */
export function createWorkspaceMode() {
  const mode = (): ComposerMode => sharedMode();
  return { mode, setMode: setComposerMode, autoAvailable: () => false };
}
