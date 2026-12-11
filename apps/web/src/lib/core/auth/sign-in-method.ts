const SIGN_IN_METHOD_KEY = 'quewd-sign-in-method';

/**
 * Remembers, for this tab, that the session came from an emailed code. Such
 * a sign-in has no Gmail grant, so first-run setup must not ask the email
 * service to provision an inbox from one (it answers 400 NoGmailGrant).
 */
export function rememberEmailCodeSignIn(emailCode: boolean) {
  try {
    if (emailCode) sessionStorage.setItem(SIGN_IN_METHOD_KEY, 'email-code');
    else sessionStorage.removeItem(SIGN_IN_METHOD_KEY);
  } catch {}
}

/** Whether this tab's session came from an emailed code. */
export function signedInWithEmailCode(): boolean {
  try {
    return sessionStorage.getItem(SIGN_IN_METHOD_KEY) === 'email-code';
  } catch {
    return false;
  }
}
