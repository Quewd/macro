/**
 * Yap's fidelity guard. A condensed message may reword anything, but the facts a
 * reader acts on (names, numbers, money, dates, times, links, emails, mentions)
 * must survive. `missingFacts` lists what the source has and the output lost, so
 * the caller can retry on a stronger model and, failing that, show them.
 */

export type YapFactKind =
  | 'url'
  | 'email'
  | 'mention'
  | 'money'
  | 'percent'
  | 'time'
  | 'date'
  | 'weekday'
  | 'month'
  | 'number'
  | 'name'
  | 'decision';

export interface YapFact {
  kind: YapFactKind;
  /** As written in the source. */
  text: string;
  /** Comparable form (lowercase url, numeric value, `nov-27`, `15:00`, ...). */
  key: string;
  index: number;
}

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
] as const;
const MONTH_WORD =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAY_WORD =
  '(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const SMALL_NUMBERS = [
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
  'twenty',
];
/** Capitalised words that are not names, even mid-sentence. */
const NOT_NAMES = new Set([
  'i',
  "i'm",
  "i'll",
  "i've",
  "i'd",
  'ok',
  'okay',
  'hi',
  'hey',
  'hello',
  'thanks',
  'thank',
  'mr',
  'mrs',
  'ms',
  'dr',
  'am',
  'pm',
  'a.m',
  'p.m',
  'tbd',
  'asap',
  'fyi',
  'btw',
  'etc',
]);

const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+|\bwww\.[^\s<>"')\]]+/gi;
const EMAIL_RE = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
const MENTION_RE = /(^|[^\w@])(@[A-Za-z][\w-]*(?:\.[\w-]+)*)/g;
const TIME_12_RE =
  /\b(\d{1,2})(?::([0-5]\d))?\s*(a\.m\.|p\.m\.|am|pm)(?![a-z])/gi;
const TIME_24_RE = /\b([01]?\d|2[0-3]):([0-5]\d)\b/g;
const DATE_MD_RE = new RegExp(
  `\\b${MONTH_WORD}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`,
  'gi'
);
const DATE_DM_RE = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_WORD}\\b`,
  'gi'
);
const DATE_ISO_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const DATE_SLASH_RE = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
const WEEKDAY_RE = new RegExp(`\\b${WEEKDAY_WORD}\\b`, 'gi');
const MONTH_RE = new RegExp(`\\b${MONTH_WORD}\\b`, 'g');
const MONEY_RE =
  /[$€£]\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn)?\b|\b\d[\d,]*(?:\.\d+)?\s?(?:usd|dollars?|bucks)\b/gi;
const PERCENT_RE = /\b\d+(?:\.\d+)?\s?(?:%|percent\b)/gi;
const NUMBER_RE = /\b\d[\d,]*(?:\.\d+)?\b/g;
const WORD_RE = /[A-Za-z][A-Za-z'’-]*/g;

function monthKey(word: string) {
  return (
    MONTHS.find((month) => word.toLowerCase().startsWith(month)) ??
    word.toLowerCase()
  );
}
function numberValue(text: string) {
  const value = Number(text.replace(/[^\d.]/g, ''));
  return Number.isFinite(value) ? String(value) : text;
}
function timeKey(hour: string, minutes: string | undefined, meridiem?: string) {
  let h = Number(hour) % 24;
  const pm = meridiem?.toLowerCase().startsWith('p');
  if (meridiem) h = (Number(hour) % 12) + (pm ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${minutes ?? '00'}`;
}

/** Replaces matched spans with spaces so later, broader patterns skip them. */
function take(
  text: string,
  pattern: RegExp,
  read: (match: RegExpExecArray) => Omit<YapFact, 'index'> | null,
  facts: YapFact[],
  offset: (match: RegExpExecArray) => number = () => 0
) {
  let masked = text;
  for (const match of text.matchAll(
    new RegExp(pattern.source, pattern.flags)
  )) {
    const fact = read(match);
    const start = (match.index ?? 0) + offset(match);
    const length = match[0].length - offset(match);
    if (fact) facts.push({ ...fact, index: start });
    masked =
      masked.slice(0, start) +
      ' '.repeat(length) +
      masked.slice(start + length);
  }
  return masked;
}

function isSentenceStart(text: string, index: number) {
  const before = text.slice(0, index).trimEnd();
  return (
    before === '' ||
    /[.!?:;\n"“(]$/.test(before) ||
    /\n\s*$/.test(text.slice(0, index))
  );
}

/** Every fact in `text` a condensed version must keep, in source order, deduplicated. */
export function protectedFacts(text: string): YapFact[] {
  const facts: YapFact[] = [];
  let rest = text;
  rest = take(
    rest,
    URL_RE,
    (m) => ({
      kind: 'url',
      text: m[0].replace(/[.,;:!?]+$/, ''),
      key: m[0].replace(/[.,;:!?]+$/, '').toLowerCase(),
    }),
    facts
  );
  rest = take(
    rest,
    EMAIL_RE,
    (m) => ({ kind: 'email', text: m[0], key: m[0].toLowerCase() }),
    facts
  );
  rest = take(
    rest,
    MENTION_RE,
    (m) => ({ kind: 'mention', text: m[2]!, key: m[2]!.toLowerCase() }),
    facts,
    (m) => m[1]!.length
  );
  rest = take(
    rest,
    TIME_12_RE,
    (m) => ({
      kind: 'time',
      text: m[0].trim(),
      key: timeKey(m[1]!, m[2], m[3]),
    }),
    facts
  );
  rest = take(
    rest,
    TIME_24_RE,
    (m) => ({ kind: 'time', text: m[0], key: timeKey(m[1]!, m[2]) }),
    facts
  );
  rest = take(
    rest,
    DATE_MD_RE,
    (m) => ({
      kind: 'date',
      text: m[0],
      key: `${monthKey(m[1]!)}-${Number(m[2])}`,
    }),
    facts
  );
  rest = take(
    rest,
    DATE_DM_RE,
    (m) => ({
      kind: 'date',
      text: m[0],
      key: `${monthKey(m[2]!)}-${Number(m[1])}`,
    }),
    facts
  );
  rest = take(
    rest,
    DATE_ISO_RE,
    (m) => ({
      kind: 'date',
      text: m[0],
      key: `${MONTHS[Number(m[2]) - 1] ?? m[2]}-${Number(m[3])}`,
    }),
    facts
  );
  rest = take(
    rest,
    DATE_SLASH_RE,
    (m) =>
      Number(m[1]) >= 1 && Number(m[1]) <= 12
        ? {
            kind: 'date',
            text: m[0],
            key: `${MONTHS[Number(m[1]) - 1]}-${Number(m[2])}`,
          }
        : null,
    facts
  );
  rest = take(
    rest,
    WEEKDAY_RE,
    (m) => ({
      kind: 'weekday',
      text: m[0],
      key: m[0].slice(0, 3).toLowerCase(),
    }),
    facts
  );
  rest = take(
    rest,
    MONTH_RE,
    // "may" is a verb far more often than a month; a capitalised month name only.
    (m) =>
      /^[A-Z]/.test(m[0]) &&
      m[0] !== 'May' &&
      !isSentenceStart(text, m.index ?? 0)
        ? { kind: 'month', text: m[0], key: monthKey(m[0]) }
        : null,
    facts
  );
  rest = take(
    rest,
    MONEY_RE,
    (m) => ({
      kind: 'money',
      text: m[0].trim(),
      key: numberValue(m[0].replace(/\s?(k|m|bn)$/i, '')),
    }),
    facts
  );
  rest = take(
    rest,
    PERCENT_RE,
    (m) => ({
      kind: 'percent',
      text: m[0].replace(/\s?percent$/i, '%'),
      key: numberValue(m[0]),
    }),
    facts
  );
  rest = take(
    rest,
    NUMBER_RE,
    (m) => ({ kind: 'number', text: m[0], key: numberValue(m[0]) }),
    facts
  );

  const words = [...rest.matchAll(WORD_RE)].map((m) => ({
    word: m[0].replace(/['’]s$/i, '').replace(/['’-]+$/, ''),
    index: m.index ?? 0,
  }));
  const capitalisedMidSentence = new Set(
    words
      .filter(
        ({ word, index }) =>
          /^[A-Z]/.test(word) && !isSentenceStart(text, index)
      )
      .map(({ word }) => word)
  );
  for (const { word, index } of words) {
    if (!/^[A-Z]/.test(word) || NOT_NAMES.has(word.toLowerCase())) continue;
    if (isSentenceStart(text, index) && !capitalisedMidSentence.has(word))
      continue;
    facts.push({ kind: 'name', text: word, key: word.toLowerCase(), index });
  }

  const seen = new Set<string>();
  return facts
    .sort((a, b) => a.index - b.index)
    .filter((fact) => {
      const id = `${fact.kind === 'money' || fact.kind === 'percent' ? 'number' : fact.kind}:${fact.key}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The facts of `source` that `output` no longer carries. */
function missingEntityFacts(source: string, output: string): YapFact[] {
  const lower = output.toLowerCase();
  const outputFacts = protectedFacts(output);
  const keys = (kinds: YapFactKind[]) =>
    new Set(
      outputFacts
        .filter((fact) => kinds.includes(fact.kind))
        .map((fact) => fact.key)
    );
  const numbers = new Set([
    ...[...output.matchAll(NUMBER_RE)].map((m) => numberValue(m[0])),
    ...SMALL_NUMBERS.flatMap((word, value) =>
      new RegExp(`\\b${word}\\b`, 'i').test(output) ? [String(value)] : []
    ),
  ]);
  const times = keys(['time']);
  const dates = keys(['date']);
  return protectedFacts(source).filter((fact) => {
    switch (fact.kind) {
      case 'url':
      case 'email':
      case 'mention':
        return !lower.includes(fact.key);
      case 'money':
      case 'percent':
      case 'number':
        return !numbers.has(fact.key);
      case 'time':
        return !times.has(fact.key);
      case 'date':
        return !dates.has(fact.key);
      case 'weekday':
      case 'month':
        return !new RegExp(`\\b${fact.key}`, 'i').test(output);
      case 'name':
        return !new RegExp(
          `(^|[^A-Za-z])${escapeRegex(fact.key)}(?![a-z])`,
          'i'
        ).test(output);
    }
  });
}

const DECISION_CUE =
  /\b(decided|agreed|approved|rejected|cancel(?:l?ed)?|going with|go with|we'?ll|we will|i'?ll|i will|won'?t|will not|must|need to|no longer|instead|only if|unless|deadline|due)\b/i;
const NEGATION =
  /\b(not|never|no|none|without|unless|no longer)\b|n't\b|\bnot\b/i;
const STOP = new Set(
  'that this with from have will your their there then than they them were been into over also about would could should just really very what when where which while'.split(
    ' '
  )
);

const stem = (word: string) => word.slice(0, 4).toLowerCase();

/** Content words of a sentence, as 4-letter stems (sign, signs, signed). */
function contentStems(sentence: string): string[] {
  return [
    ...new Set(
      (sentence.match(/[A-Za-z][A-Za-z'-]{3,}/g) ?? [])
        .filter((word) => !STOP.has(word.toLowerCase()))
        .map(stem)
    ),
  ];
}

/**
 * Decisions: every source sentence that states a decision, commitment, deadline
 * or condition must still be recognisable in the output (at least half of its
 * content words survive) and keep its negation. The entity guard cannot see
 * "we are NOT shipping" turning into "we are shipping".
 */
export function missingDecisions(source: string, output: string): YapFact[] {
  const outputStems = new Set(contentStems(output));
  const outputNegates = NEGATION.test(output);
  const sentences = source
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const missing: YapFact[] = [];
  let index = 0;
  for (const sentence of sentences) {
    const here = index;
    index += sentence.length + 1;
    if (!DECISION_CUE.test(sentence)) continue;
    const stems = contentStems(sentence);
    if (!stems.length) continue;
    const kept = stems.filter((s) => outputStems.has(s)).length;
    const lostNegation = NEGATION.test(sentence) && !outputNegates;
    if (kept / stems.length < 0.5 || lostNegation) {
      missing.push({
        kind: 'decision',
        text: sentence,
        key: sentence.toLowerCase(),
        index: here,
      });
    }
  }
  return missing;
}

/** Everything the reader acts on: entities and decisions. */
export function missingFacts(source: string, output: string): YapFact[] {
  return [
    ...missingEntityFacts(source, output),
    ...missingDecisions(source, output),
  ];
}
