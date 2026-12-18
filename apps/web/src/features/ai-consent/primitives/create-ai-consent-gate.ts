import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { createSignal } from 'solid-js';
import { parseAiConsent, serializeAiConsent } from '../core/ai-consent';

const STORE = createUserScopedStorage('quewd:ai-consent');

/**
 * Asks once per account (on this device) before text, files or audio first go
 * to an AI provider. `guard` runs the action now when the account already
 * agreed, otherwise opens the notice and runs it after "Agree". Acceptance is
 * read from storage on every call, so every composer sees an agreement made in
 * another one.
 */
export function createAiConsentGate(userId: () => string) {
  const [open, setOpen] = createSignal(false);
  let pending: { run: () => void; cancel?: () => void } | undefined;

  const granted = () => parseAiConsent(STORE.read(userId()));
  const guard = (run: () => void, cancel?: () => void) => {
    if (granted()) return run();
    pending = { run, cancel };
    setOpen(true);
  };
  const accept = () => {
    STORE.write(userId(), serializeAiConsent(new Date()));
    setOpen(false);
    const next = pending;
    pending = undefined;
    next?.run();
  };
  const decline = () => {
    const next = pending;
    pending = undefined;
    next?.cancel?.();
    setOpen(false);
  };
  return { open, granted, guard, accept, decline };
}

export type AiConsentGate = ReturnType<typeof createAiConsentGate>;
