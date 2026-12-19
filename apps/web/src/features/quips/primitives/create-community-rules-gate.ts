import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { createSignal } from 'solid-js';

/** Bump when the rules change so everyone agrees again. */
export const COMMUNITY_RULES_VERSION = 1;

const STORE = createUserScopedStorage('quewd:quips-rules');

export function serializeRulesAcceptance(now: Date): string {
  return JSON.stringify({
    version: COMMUNITY_RULES_VERSION,
    acceptedAt: now.toISOString(),
  });
}

/** True only for a stored agreement to the current rules. */
export function parseRulesAcceptance(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const value: unknown = JSON.parse(raw);
    return (
      typeof value === 'object' &&
      value !== null &&
      'version' in value &&
      value.version === COMMUNITY_RULES_VERSION
    );
  } catch {
    return false;
  }
}

/**
 * Asks once per account before its first quip. `guard` runs the post now when
 * the account already agreed, otherwise opens the rules and runs it after
 * "Agree and post".
 */
export function createCommunityRulesGate(userId: () => string) {
  const [open, setOpen] = createSignal(false);
  let pending: (() => void) | undefined;
  const granted = () => parseRulesAcceptance(STORE.read(userId()));
  const guard = (run: () => void) => {
    if (granted()) return run();
    pending = run;
    setOpen(true);
  };
  const accept = () => {
    STORE.write(userId(), serializeRulesAcceptance(new Date()));
    setOpen(false);
    const next = pending;
    pending = undefined;
    next?.();
  };
  const decline = () => {
    pending = undefined;
    setOpen(false);
  };
  return { open, granted, guard, accept, decline };
}

export type CommunityRulesGate = ReturnType<typeof createCommunityRulesGate>;
