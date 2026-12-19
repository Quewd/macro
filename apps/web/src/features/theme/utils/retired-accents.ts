// The sign-up accent picker once offered gold (Amber) and violet (Lilac).
// Quewd is blue and white, so a theme saved with either turns Quewd blue.
const RETIRED_ACCENTS = new Set(['#f4c65c', '#b8a1ed']);
const QUEWD_BLUE = '#089DEF';

/** Quewd blue in place of a retired accent; any other color unchanged. */
export function blueIfRetiredAccent(color: string): string {
  return RETIRED_ACCENTS.has(color.toLowerCase()) ? QUEWD_BLUE : color;
}

export function withoutRetiredAccent<T extends Record<string, string>>(
  tokens: T
): T {
  const accent = tokens.accent;
  if (!accent || blueIfRetiredAccent(accent) === accent) return tokens;
  return { ...tokens, accent: QUEWD_BLUE };
}
