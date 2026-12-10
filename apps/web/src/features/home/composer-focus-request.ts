import { createSignal } from 'solid-js';

/**
 * A one-shot request to focus Home's Q composer, made by New Chat (Cmd+N and
 * the desktop File menu). Home may not be mounted yet when it is made, so the
 * composer reads it when it appears; a request older than this is dropped so a
 * failed navigation does not steal focus later.
 */
const REQUEST_TTL_MS = 3000;

const [requestedAt, setRequestedAt] = createSignal<number | undefined>();

export function requestHomeComposerFocus(): void {
  setRequestedAt(Date.now());
}

/** Whether a fresh focus request is waiting; tracks for effects. */
export function homeComposerFocusRequested(): boolean {
  const at = requestedAt();
  return at !== undefined && Date.now() - at <= REQUEST_TTL_MS;
}

/** Takes the pending request, so only one composer answers it. */
export function consumeHomeComposerFocus(): boolean {
  const pending = homeComposerFocusRequested();
  setRequestedAt(undefined);
  return pending;
}
