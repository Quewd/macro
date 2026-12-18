/**
 * The one-time notice shown before an account first sends anything to an AI
 * provider. Bump `AI_CONSENT_VERSION` when the list below changes so everyone
 * is asked again. Keep this list equal to the AI providers section of the
 * privacy policy (`public-site/legal/legal-pages.json`); a test pins that.
 */
export const AI_CONSENT_VERSION = 1;

export const AI_PROVIDERS = [
  'Google (Gemini)',
  'Anthropic (Claude)',
  'OpenAI',
  'OpenRouter',
  'Fireworks AI',
  'Cohere',
  'Deepgram',
] as const;

type StoredConsent = { version: number; acceptedAt: string };

export function serializeAiConsent(now: Date): string {
  const stored: StoredConsent = {
    version: AI_CONSENT_VERSION,
    acceptedAt: now.toISOString(),
  };
  return JSON.stringify(stored);
}

/** True only for a stored acceptance of the current version. */
export function parseAiConsent(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const value: unknown = JSON.parse(raw);
    return (
      typeof value === 'object' &&
      value !== null &&
      'version' in value &&
      value.version === AI_CONSENT_VERSION
    );
  } catch {
    return false;
  }
}
