/**
 * Small text helpers shared by the prompt sheet compiler and linter. Pure, no dependencies.
 */

/** Em dash and en dash never reach a prompt (lint L-X03): they become a comma. */
export function sanitize(text: string): string {
  return text
    .replace(/\s*[–—]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A field value as text: strings as they are, numbers and booleans spelled, anything else the fallback. */
export function asText(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return fallback;
}

export function capFirst(text: string): string {
  return text.length === 0
    ? text
    : text.charAt(0).toUpperCase() + text.slice(1);
}

export function lowerFirst(text: string): string {
  return text.length === 0
    ? text
    : text.charAt(0).toLowerCase() + text.slice(1);
}

/** `a, b and c`. */
export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** `a, b or c`. */
export function orList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** Splits each item on top-level commas, so `camera, framing` joins as two items. */
export function flattenCommas(items: readonly string[]): string[] {
  return items
    .flatMap((item) => item.split(/,\s*/))
    .filter((item) => item.length > 0);
}

export function wordCount(text: string): number {
  const matches = text.match(/\S+/g);
  return matches ? matches.length : 0;
}

export function byteLength(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Ends a clause with a full stop unless it already ends a sentence. */
export function closeSentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return trimmed;
  return /[.!?»"]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
] as const;
const TENS = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
] as const;

/** Spells a whole number from 0 to 999,999 (`42` -> `forty-two`). Larger numbers come back as digits. */
export function spellNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  if (n < 20) return ONES[n] ?? String(n);
  if (n < 100) {
    const rest = n % 10;
    return rest === 0
      ? (TENS[Math.floor(n / 10)] ?? '')
      : `${TENS[Math.floor(n / 10)]}-${ONES[rest]}`;
  }
  if (n < 1000) {
    const rest = n % 100;
    return `${ONES[Math.floor(n / 100)]} hundred${rest === 0 ? '' : ` ${spellNumber(rest)}`}`;
  }
  const rest = n % 1000;
  return `${spellNumber(Math.floor(n / 1000))} thousand${rest === 0 ? '' : ` ${spellNumber(rest)}`}`;
}
