/**
 * The user's own words, applied to what they said: a dictionary that fixes the
 * spelling of names and terms the speech engine gets wrong, and snippets that
 * turn a spoken trigger into saved text. Pure and deterministic, so it runs
 * before any model and in every voice mode, including Plain.
 */

export interface Snippet {
  trigger: string;
  text: string;
}

const escapeRegex = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "OpenWhispr" -> ["Open", "Whispr"]; "Cherish Anderson" -> ["Cherish", "Anderson"]. */
function parts(term: string): string[] {
  return term
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .split(/[\s-]+/u)
    .filter(Boolean);
}

/** A word matches whole: no letter or digit may touch either end. */
const bounded = (body: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');

function dictionaryPattern(term: string) {
  const pieces = parts(term).map(escapeRegex);
  return pieces.length ? bounded(pieces.join('[\\s-]?')) : undefined;
}

export function applyVocabulary(
  text: string,
  options: { dictionary?: readonly string[]; snippets?: readonly Snippet[] }
): string {
  let out = text;
  // Longest triggers first, so "cal link two" is not eaten by "cal link".
  const snippets = [...(options.snippets ?? [])].sort(
    (a, b) => b.trigger.length - a.trigger.length
  );
  for (const { trigger, text: replacement } of snippets) {
    const pattern = dictionaryPattern(trigger.trim());
    if (pattern) out = out.replace(pattern, () => replacement);
  }
  for (const term of options.dictionary ?? []) {
    const pattern = dictionaryPattern(term.trim());
    if (pattern) out = out.replace(pattern, () => term.trim());
  }
  return out;
}

/** One word or name per line, or comma-separated; repeats (any case) dropped. */
export function parseDictionary(source: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const raw of source.split(/[\n,]/u)) {
    const word = raw.trim();
    if (!word || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    words.push(word);
  }
  return words;
}

/** Lines of `trigger => text`; a line without both parts is ignored. */
export function parseSnippets(source: string): Snippet[] {
  const snippets: Snippet[] = [];
  for (const line of source.split('\n')) {
    const at = line.indexOf('=>');
    if (at < 0) continue;
    const trigger = line.slice(0, at).trim();
    const text = line.slice(at + 2).trim();
    if (trigger && text) snippets.push({ trigger, text });
  }
  return snippets;
}

/** The language of the speech: the user's pick, or the browser's when "auto". */
export function speechLanguage(setting: string, browser: string): string {
  return setting && setting !== 'auto' ? setting : browser || 'en-US';
}
