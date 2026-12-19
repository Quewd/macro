import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { isDesktopPlatform, isTauri } from '@core/util/platform';
import { invoke } from '@tauri-apps/api/core';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { createEffect, onCleanup } from 'solid-js';
import type { DictationController } from './core/types';
import {
  createGlobalDictation,
  type PasteFailure,
  setPasteMode,
} from './global-dictation';
import {
  holdToTalkKey,
  pasteIntoOtherApps,
  setHoldToTalkKey,
  setPasteIntoOtherApps,
} from './settings';

/** Sent by the desktop app's global hold-to-talk key (`hold_to_talk.rs`). */
export const HOLD_TO_TALK_EVENT = 'hold-to-talk';
const SURFACE = 'hold-to-talk';

/** The composer the hold-to-talk key records into: the one last focused. */
let target: DictationController | undefined;

export function setHoldToTalkTarget(controller: DictationController) {
  target = controller;
}

/**
 * Records for the key when Quewd is not in front and the user opted in to
 * dictating into other apps; its words are pasted into the app in front.
 */
let globalDictation: DictationController | undefined;
export function setGlobalDictation(
  controller: DictationController | undefined
) {
  globalDictation = controller;
}

const isActive = (controller: DictationController) =>
  controller.phase() === 'listening' || controller.phase() === 'starting';

/** Told when the key is pressed with nowhere to type. */
let onNoTarget: (() => void) | undefined;
export function setHoldToTalkNoTarget(handler: (() => void) | undefined) {
  onNoTarget = handler;
}

export function clearHoldToTalkTarget(controller: DictationController) {
  if (target === controller) target = undefined;
}

/**
 * Key down starts recording in the target; key up finishes it, so the words
 * land in the composer. Returns whether anything was started or finished.
 */
export function handleHold(payload: unknown): boolean {
  const body = payload as { pressed?: unknown; background?: unknown } | null;
  const pressed = body?.pressed;
  if (typeof pressed !== 'boolean') return false;
  // A recording for another app ends on key-up wherever the window is.
  if (!pressed && globalDictation && isActive(globalDictation)) {
    fireAndForget(globalDictation.confirm(), SURFACE);
    return true;
  }
  if (body?.background === true) {
    if (!pressed || !globalDictation || globalDictation.phase() !== 'idle')
      return false;
    fireAndForget(globalDictation.start(), SURFACE);
    return true;
  }
  if (!target) {
    if (pressed) onNoTarget?.();
    return false;
  }
  const controller = target;
  if (pressed) {
    if (controller.phase() !== 'idle') return false;
    fireAndForget(controller.start(), SURFACE);
    return true;
  }
  if (controller.phase() !== 'listening' && controller.phase() !== 'starting')
    return false;
  fireAndForget(controller.confirm(), SURFACE);
  return true;
}

/** Let go of the key the way the user would: finish what was recorded. */
export function releaseHoldToTalk() {
  if (
    target &&
    (target.phase() === 'listening' || target.phase() === 'starting')
  )
    fireAndForget(target.confirm(), SURFACE);
}

export function useHoldToTalk(): void {
  if (!isTauri() || !isDesktopPlatform()) return;
  // The native side starts with no key; hand it the one chosen in Settings.
  const key = holdToTalkKey();
  if (key)
    fireAndForget(
      invoke('hold_to_talk_set', { accelerator: key }).catch(() =>
        setHoldToTalkKey('')
      ),
      SURFACE
    );
  // Dictating into other apps: opt-in, and macOS has the final say.
  const global = createGlobalDictation((kind: PasteFailure) =>
    toast.failure(
      kind === 'permission'
        ? t('dictation.pastePermission')
        : kind === 'clipboard-not-text'
          ? t('dictation.pasteClipboard')
          : t('dictation.pasteFailed')
    )
  );
  createEffect(() => {
    const on = pasteIntoOtherApps();
    fireAndForget(
      setPasteMode(on).then((granted) => {
        if (on && !granted) {
          setPasteIntoOtherApps(false);
          toast.failure(t('dictation.pastePermission'));
          return;
        }
        setGlobalDictation(on ? global : undefined);
      }),
      SURFACE
    );
  });
  onCleanup(() => setGlobalDictation(undefined));
  // A lost key-up (focus moved away, the window hid) must not leave the mic on.
  const onLost = () => {
    if (document.visibilityState === 'hidden' || !document.hasFocus())
      releaseHoldToTalk();
  };
  window.addEventListener('blur', onLost);
  document.addEventListener('visibilitychange', onLost);
  onCleanup(() => {
    window.removeEventListener('blur', onLost);
    document.removeEventListener('visibilitychange', onLost);
  });

  const unlisten = getCurrentWebviewWindow().listen<unknown>(
    HOLD_TO_TALK_EVENT,
    (event) => {
      handleHold(event.payload);
    }
  );
  onCleanup(() =>
    fireAndForget(
      (async () => {
        const stop: UnlistenFn = await unlisten;
        await stop();
      })(),
      SURFACE
    )
  );
}
