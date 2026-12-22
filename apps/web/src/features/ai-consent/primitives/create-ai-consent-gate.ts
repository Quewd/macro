import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { createEffect, createSignal, on } from 'solid-js';
import {
  AI_CONSENT_VERSION,
  parseAiConsent,
  serializeAiConsent,
} from '../core/ai-consent';

const STORE = createUserScopedStorage('quewd:ai-consent');
/** Asked unprompted already on this device: after "Not now" only a tap asks. */
const PROMPTED = createUserScopedStorage('quewd:ai-consent-prompted');

/** The account's own record of the agreement, kept by the server. */
export type AccountConsent = {
  /** true / false once known; undefined while loading or unreachable. */
  agreed: () => boolean | undefined;
  /** Done asking the account, even if it could not answer (offline). */
  settled: () => boolean;
  /** Save the agreement on the account (every device then knows). */
  record: (version: number) => void;
};

/**
 * Asks once per account before text, files or audio first go to an AI
 * provider. `guard` runs the action now when the account already agreed,
 * otherwise opens the notice and runs it after "Agree" (so a tap on the mic
 * still records once agreed). The agreement lives on the account; this
 * device keeps a copy so it works offline and before the account loads, and
 * hands an agreement made here before the account kept one up to it.
 */
export function createAiConsentGate(
  userId: () => string,
  account?: AccountConsent
) {
  const [open, setOpen] = createSignal(false);
  const [localTick, setLocalTick] = createSignal(0);
  let pending: { run: () => void; cancel?: () => void } | undefined;

  const local = () => {
    localTick();
    return parseAiConsent(STORE.read(userId()));
  };
  const remember = () => {
    STORE.write(userId(), serializeAiConsent(new Date()));
    setLocalTick((tick) => tick + 1);
  };
  const granted = () => account?.agreed() === true || local();
  /** The account was asked (or there is none); this device decides when it can't say. */
  const settled = () => !account || account.settled();

  if (account) {
    createEffect(
      on([account.agreed, local], ([agreed, here]) => {
        // Agreed on another device: this one stops asking too.
        if (agreed === true && !here) remember();
        // Agreed here before the account kept it: hand it up once.
        if (agreed === false && here) account.record(AI_CONSENT_VERSION);
      })
    );
  }

  const guard = (run: () => void, cancel?: () => void) => {
    if (granted()) return run();
    pending = { run, cancel };
    setOpen(true);
  };
  /**
   * Ask without a held action (first time iQ opens), once on this device:
   * after "Not now" it waits until an AI action is tapped. Only for a
   * signed-in account whose answer is known.
   */
  const prompt = () => {
    if (!account?.settled() || granted() || open()) return;
    if (PROMPTED.read(userId())) return;
    PROMPTED.write(userId(), '1');
    setOpen(true);
  };
  const accept = () => {
    remember();
    account?.record(AI_CONSENT_VERSION);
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
  return { open, granted, settled, guard, prompt, accept, decline };
}

export type AiConsentGate = ReturnType<typeof createAiConsentGate>;
