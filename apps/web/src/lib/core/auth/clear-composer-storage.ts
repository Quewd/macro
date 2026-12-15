export const COMPOSER_STORAGE_CLEARED = 'macro:composer-storage-cleared';

/** Edited order scripts in the teleprompter: a client's text. */
export const TELEPROMPTER_EDITS = 'quewd:teleprompter-edits';

/** Remove saved composer text and attachment references on explicit logout. */
export function clearComposerStorage(): void {
  // Retire mounted autosavers before removing data; auth teardown can await I/O.
  window.dispatchEvent(new Event(COMPOSER_STORAGE_CLEARED));
  for (let index = localStorage.length - 1; index >= 0; index--) {
    const key = localStorage.key(index);
    if (
      key?.startsWith('input-value-') ||
      key?.startsWith('task-composer-submission:') ||
      key?.startsWith('task-composer-draft') ||
      // A new routine's draft, and each shared template's under its id.
      key?.startsWith('routine-composer-draft') ||
      key?.startsWith('attachment-tracker-') ||
      key?.startsWith('channel-reply-target:') ||
      key?.startsWith(`${TELEPROMPTER_EDITS}:`)
    ) {
      localStorage.removeItem(key);
    }
  }
}
