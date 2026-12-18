/**
 * What happens after someone signs in with an emailed code: offer to add a
 * password if they have none, or, when they came through "Forgot password?",
 * ask for the new one. The sign-in screen unmounts the moment the session
 * appears, so the choice rides in storage to the app shell.
 */

export type PasswordPromptIntent = 'reset' | 'offer';
export type PasswordPromptShow = 'reset' | 'offer' | 'none';

const INTENT_KEY = 'quewd.password-prompt';
const DISMISSED_KEY = 'quewd.password-prompt-dismissed';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function sessionStore(): Store | undefined {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

function localStore(): Store | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Notes that the next sign-in should lead to a password prompt. A reset is never downgraded to an offer. */
export function rememberPasswordPrompt(
  intent: PasswordPromptIntent,
  store: Store | undefined = sessionStore()
): void {
  if (!store) return;
  try {
    if (intent === 'offer' && store.getItem(INTENT_KEY) === 'reset') return;
    store.setItem(INTENT_KEY, intent);
  } catch {
    // Storage may be unavailable; the prompt is a courtesy.
  }
}

/** Reads the remembered intent and forgets it. */
export function takePasswordPrompt(
  store: Store | undefined = sessionStore()
): PasswordPromptIntent | undefined {
  if (!store) return undefined;
  try {
    const value = store.getItem(INTENT_KEY);
    store.removeItem(INTENT_KEY);
    return value === 'reset' || value === 'offer' ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Drops a remembered intent, such as when a sign-in did not finish. */
export function forgetPasswordPrompt(
  store: Store | undefined = sessionStore()
): void {
  try {
    store?.removeItem(INTENT_KEY);
  } catch {
    // Nothing to forget.
  }
}

export function passwordPromptDismissed(
  store: Store | undefined = localStore()
): boolean {
  try {
    return store?.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** "Not now" is final: the password stays reachable in Settings > Account. */
export function dismissPasswordPrompt(
  store: Store | undefined = localStore()
): void {
  try {
    store?.setItem(DISMISSED_KEY, '1');
  } catch {
    // The dismissal then only lasts as long as the page.
  }
}

/** What to show for a remembered intent. `hasPassword` is undefined while unknown. */
export function passwordPromptToShow(input: {
  intent: PasswordPromptIntent | undefined;
  hasPassword: boolean | undefined;
  dismissed: boolean;
}): PasswordPromptShow {
  if (input.intent === 'reset') return 'reset';
  if (
    input.intent === 'offer' &&
    input.hasPassword === false &&
    !input.dismissed
  )
    return 'offer';
  return 'none';
}
