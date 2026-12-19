/** The key of the words to show for a failed Quips action: slow down when the limit was hit, else the plain one. */
export function failureKey<K extends string>(
  error: unknown,
  fallback: K
): K | 'quips.tooMany' | 'quips.rulesBlocked' {
  const message = error instanceof Error ? error.message : '';
  if (/community rules/.test(message)) return 'quips.rulesBlocked';
  return /status: 429\b/.test(message) ? 'quips.tooMany' : fallback;
}
