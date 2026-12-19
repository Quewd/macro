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
  | 'relative'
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
const UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const SCALES: Record<string, number> = {
  hundred: 100,
  thousand: 1_000,
  million: 1_000_000,
  billion: 1_000_000_000,
};
const NUM_WORD = `(?:${[...Object.keys(UNITS), ...Object.keys(TENS), ...Object.keys(SCALES)].join('|')})`;
const NUM_RUN_RE = new RegExp(
  `(?<![\\p{L}-])${NUM_WORD}(?:[\\s-]+(?:and\\s+)?${NUM_WORD})*(?![\\p{L}-])`,
  'giu'
);
const DIGIT_SCALE_RE = /(\d[\d,]*(?:\.\d+)?)\s+(thousand|million|billion)\b/gi;

/** "three hundred and five" -> 305, or undefined for a run that is not a number. */
function wordsToNumber(run: string): number | undefined {
  let total = 0;
  let current = 0;
  let last: 'unit' | 'tens' | 'scale' | undefined;
  for (const word of run.toLowerCase().split(/[\s-]+/)) {
    if (word === 'and') continue;
    if (word in UNITS) {
      if (last === 'unit') return undefined;
      current += UNITS[word]!;
      last = 'unit';
    } else if (word in TENS) {
      if (last === 'unit' || last === 'tens') return undefined;
      current += TENS[word]!;
      last = 'tens';
    } else if (word === 'hundred') {
      current = (current || 1) * 100;
      last = 'scale';
    } else {
      total += (current || 1) * SCALES[word]!;
      current = 0;
      last = 'scale';
    }
  }
  return total + current;
}

/**
 * Spelled-out numbers become digits ("three pm" -> "3 pm", "five thousand
 * dollars" -> "5000 dollars", "ten o'clock" -> "10:00"), so both sides of a
 * comparison are checked by value. A lone "one" or "zero" stays a word: it is a
 * pronoun far more often than a quantity.
 */
export function normalizeNumbers(text: string): string {
  return text
    .replace(NUM_RUN_RE, (run) => {
      if (/^(one|zero)$/i.test(run)) return run;
      const value = wordsToNumber(run);
      return value === undefined ? run : String(value);
    })
    .replace(DIGIT_SCALE_RE, (_, digits: string, scale: string) =>
      String(Number(digits.replace(/,/g, '')) * SCALES[scale.toLowerCase()]!)
    )
    .replace(/\b(\d{1,2})\s*o['’]clock\b/gi, '$1:00');
}

const COMMON_SUBJECTS = new Set(
  'we he she they it this that there who what which you i these those everyone someone nobody people please so and but then also if when while after before maybe thanks yes no'.split(
    ' '
  )
);
/** A capitalised word at a sentence start is a name when one of these follows. */
const AFTER_NAME = new Set(
  "will would can could should must may might is are was were has had said says wants needs asked thinks agreed decided sent owes needs 'll 's did does".split(
    ' '
  )
);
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
const MONTH_RE = new RegExp(`\\b${MONTH_WORD}\\b`, 'gi');
const RELATIVE_RE =
  /\b(?:tomorrow|today|tonight|yesterday|(?:next|this|last)\s+(?:week|month|quarter|year|weekend)|end\s+of\s+(?:the\s+)?(?:day|week|month|quarter|year)|eod|eow|eom)\b/gi;
const MONEY_RE =
  /[$€£]\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn)?\b|\b\d[\d,]*(?:\.\d+)?\s?(?:usd|dollars?|bucks)\b/gi;
const PERCENT_RE = /\b\d+(?:\.\d+)?\s?(?:%|percent\b)/gi;
const NUMBER_RE = /\b\d[\d,]*(?:\.\d+)?\b/g;
const WORD_RE = /\p{L}[\p{L}'’-]*/gu;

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
const MULTIPLIER: Record<string, number> = { k: 1e3, m: 1e6, bn: 1e9 };
/** "$5m" -> "5000000", "$5k" -> "5000", "5 dollars" -> "5". */
function moneyValue(text: string) {
  const match = /(\d[\d,]*(?:\.\d+)?)\s?(k|m|bn)?(?![\p{L}])/iu.exec(text);
  if (!match) return text;
  const base = Number(match[1]!.replace(/,/g, ''));
  const factor = MULTIPLIER[match[2]?.toLowerCase() ?? ''] ?? 1;
  return String(base * factor);
}
function timeKey(hour: string, minutes: string | undefined, meridiem?: string) {
  let h = Number(hour) % 24;
  const pm = meridiem?.toLowerCase().startsWith('p');
  if (meridiem) h = (Number(hour) % 12) + (pm ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${minutes ?? '00'}`;
}
function relativeKey(text: string) {
  const key = text.toLowerCase().replace(/\s+/g, ' ').replace(' the ', ' ');
  return key === 'eod'
    ? 'end of day'
    : key === 'eow'
      ? 'end of week'
      : key === 'eom'
        ? 'end of month'
        : key;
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

const isCapital = (word: string) => /^\p{Lu}/u.test(word);
const FULL_WEEKDAY =
  /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;

/** Every fact in `text` a condensed version must keep, in source order, deduplicated. */
export function protectedFacts(input: string): YapFact[] {
  const text = normalizeNumbers(input);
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
  const dateRead = (month: number, day: number) => (m: RegExpExecArray) =>
    m[month]!.toLowerCase() === 'may' && !isCapital(m[month]!)
      ? null
      : {
          kind: 'date' as const,
          text: m[0],
          key: `${monthKey(m[month]!)}-${Number(m[day])}`,
        };
  rest = take(rest, DATE_MD_RE, dateRead(1, 2), facts);
  rest = take(rest, DATE_DM_RE, dateRead(2, 1), facts);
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
    RELATIVE_RE,
    (m) => ({ kind: 'relative', text: m[0], key: relativeKey(m[0]) }),
    facts
  );
  rest = take(
    rest,
    WEEKDAY_RE,
    // "sat", "sun", "wed" are words too: an abbreviation counts only capitalised.
    (m) =>
      FULL_WEEKDAY.test(m[0]) || isCapital(m[0])
        ? { kind: 'weekday', text: m[0], key: m[0].slice(0, 3).toLowerCase() }
        : null,
    facts
  );
  rest = take(
    rest,
    MONTH_RE,
    // "may" is a verb far more often than a month; a capitalised month name only.
    (m) =>
      isCapital(m[0]) && m[0] !== 'May' && !isSentenceStart(text, m.index ?? 0)
        ? { kind: 'month', text: m[0], key: monthKey(m[0]) }
        : null,
    facts
  );
  rest = take(
    rest,
    MONEY_RE,
    (m) => ({ kind: 'money', text: m[0].trim(), key: moneyValue(m[0]) }),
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

  const words = [...rest.matchAll(WORD_RE)].map((m, position, all) => ({
    word: m[0].replace(/['’]s$/i, '').replace(/['’-]+$/, ''),
    index: m.index ?? 0,
    next: all[position + 1]?.[0].toLowerCase(),
  }));
  const capitalisedMidSentence = new Set(
    words
      .filter(
        ({ word, index }) => isCapital(word) && !isSentenceStart(text, index)
      )
      .map(({ word }) => word.toLowerCase())
  );
  for (const { word, index, next } of words) {
    const lower = word.toLowerCase();
    if (!isCapital(word) || NOT_NAMES.has(lower)) continue;
    if (isSentenceStart(text, index)) {
      // "Todd will send": a sentence-initial word before a verb is a person.
      const subject =
        !COMMON_SUBJECTS.has(lower) &&
        next !== undefined &&
        AFTER_NAME.has(next);
      if (!subject && !capitalisedMidSentence.has(lower)) continue;
    }
    facts.push({ kind: 'name', text: word, key: lower, index });
  }

  const seen = new Set<string>();
  return facts
    .sort((a, b) => a.index - b.index)
    .filter((fact) => {
      const id = `${fact.kind}:${fact.key}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** What the output carries, by kind, for comparison. */
function carried(output: string) {
  const text = normalizeNumbers(output);
  const facts = protectedFacts(output);
  const keys = (kind: YapFactKind) =>
    new Set(facts.filter((fact) => fact.kind === kind).map((f) => f.key));
  return {
    text,
    lower: text.toLowerCase(),
    numbers: new Set(
      [...text.matchAll(NUMBER_RE)].map((m) => numberValue(m[0]))
    ),
    // Months are matched leniently in the output: any month word, any case.
    months: new Set([...text.matchAll(MONTH_RE)].map((m) => monthKey(m[0]))),
    money: keys('money'),
    percent: keys('percent'),
    time: keys('time'),
    date: keys('date'),
    weekday: keys('weekday'),
    relative: keys('relative'),
  };
}

/** The facts of `source` that `output` no longer carries. */
function missingEntityFacts(source: string, output: string): YapFact[] {
  const out = carried(output);
  return protectedFacts(source).filter((fact) => {
    switch (fact.kind) {
      case 'url':
      case 'email':
      case 'mention':
        return !out.lower.includes(fact.key);
      case 'money':
        return !out.money.has(fact.key);
      case 'percent':
        return !out.percent.has(fact.key);
      case 'number':
        return !out.numbers.has(fact.key);
      case 'time':
        return !out.time.has(fact.key);
      case 'date':
        return !out.date.has(fact.key);
      case 'weekday':
        return !out.weekday.has(fact.key);
      case 'relative':
        return !out.relative.has(fact.key);
      case 'month':
        return !out.months.has(fact.key);
      case 'name':
        return !new RegExp(
          `(?<![\\p{L}])${escapeRegex(fact.key)}(?![\\p{L}])`,
          'iu'
        ).test(out.text);
      default:
        return false;
    }
  });
}

const ADDED_KINDS: YapFactKind[] = [
  'url',
  'email',
  'mention',
  'money',
  'percent',
  'time',
  'date',
  'weekday',
  'relative',
];

/**
 * Facts the rewrite ADDED: a figure, time, date, link or weekday the source
 * never had. A "faithful" rewrite that invents $5,000 for $500 is as bad as one
 * that drops it.
 */
export function unsupportedFacts(source: string, output: string): YapFact[] {
  const known = new Set(
    protectedFacts(source).map((fact) => `${fact.kind}:${fact.key}`)
  );
  return protectedFacts(output).filter(
    (fact) =>
      ADDED_KINDS.includes(fact.kind) && !known.has(`${fact.kind}:${fact.key}`)
  );
}

const DECISION_CUE =
  /\b(?:decided|agreed|approved?|rejected?|cancel(?:l?ed)?|going with|go with|we'?ll|we will|i'?ll|i will|won'?t|can'?t|cannot|will not|must|needs? to|no longer|instead|only|unless|except|if|until|deadline|due|might|maybe|perhaps|probably|promise|refus\w*|declin\w*)\b|\b(?:send|ship|pay|book|call|email|review|sign|deliver|schedule|share|update|fix|confirm|finish|submit|buy|order|move|cut|add|remove|keep|use|ask|tell)\w*/i;
/** Wording that withholds or reverses: not, never, no, without, can't, refuse. */
const NEGATION =
  /\b(not|never|no|none|nobody|nothing|without|cannot|refus\w*|declin\w*|reject\w*|cancel\w*|no longer)\b|n['’]t\b/i;
/** Wording that attaches a condition or a limit. */
const CONDITION =
  /\b(if|unless|only|except|provided|otherwise|until|requires?|pending)\b/i;
/** Wording that makes a statement tentative. */
const HEDGE_SOURCE =
  /\b(might|maybe|perhaps|probably|possibly|hopefully|not sure|unsure|can['’]t promise)\b/i;
const HEDGE_OUTPUT =
  /\b(might|maybe|may|could|perhaps|probably|possibl\w*|hopefully|unsure|tentative|promise|not sure|likely|if)\b/i;
const STOP = new Set(
  'dollars dollar percent bucks that this with from have will your their there then than they them were been into over also about would could should just really very what when where which while first then once only even still maybe'.split(
    ' '
  )
);

const stem = (word: string) => word.slice(0, 4).toLowerCase();

/** Content words of a sentence, as 4-letter stems (sign, signs, signed). */
function contentStems(sentence: string): string[] {
  return [
    ...new Set(
      (sentence.match(/\p{L}[\p{L}'-]{3,}/gu) ?? [])
        .filter((word) => !STOP.has(word.toLowerCase()))
        .map(stem)
    ),
  ];
}

const sentencesOf = (text: string) =>
  text
    .split(/(?<=[.!?;])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

/** A spoken self-correction ("no wait", "I mean") is not a negation. */
const withoutCorrections = (sentence: string) =>
  sentence.replace(/\bno,?\s+wait\b|\bi mean\b/gi, ' ');

/**
 * Meaning, sentence by sentence. A source sentence that acts (a decision, ask,
 * commitment, deadline, condition) or carries real content must still be
 * recognisable in the output (enough of its content words survive), and the
 * output sentences that cover it must keep its negation, condition and hedge:
 * "we are NOT shipping" elsewhere does not excuse "shipping".
 */
export function missingDecisions(
  rawSource: string,
  rawOutput: string
): YapFact[] {
  const source = normalizeNumbers(rawSource);
  const output = normalizeNumbers(rawOutput);
  const outputSentences = sentencesOf(output).map((sentence) => ({
    sentence,
    stems: new Set(contentStems(sentence)),
  }));
  const outputStems = new Set(outputSentences.flatMap((s) => [...s.stems]));
  const missing: YapFact[] = [];
  let index = 0;
  for (const sentence of sentencesOf(source)) {
    const here = index;
    index += sentence.length + 1;
    const stems = contentStems(sentence);
    const acts =
      DECISION_CUE.test(sentence) ||
      NEGATION.test(withoutCorrections(sentence)) ||
      CONDITION.test(sentence) ||
      HEDGE_SOURCE.test(sentence);
    if (!stems.length || (!acts && stems.length < 3)) continue;
    const kept = stems.filter((s) => outputStems.has(s)).length;
    const covering = outputSentences
      .filter((o) => stems.some((s) => o.stems.has(s)))
      .map((o) => o.sentence)
      .join(' ');
    const plain = withoutCorrections(sentence);
    const lostCue =
      (NEGATION.test(plain) && !NEGATION.test(covering)) ||
      (CONDITION.test(plain) && !CONDITION.test(covering)) ||
      (HEDGE_SOURCE.test(plain) && !HEDGE_OUTPUT.test(covering));
    if (kept / stems.length < (acts ? 0.5 : 0.4) || lostCue) {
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

/** Facts that read the same in every language. */
const LANGUAGE_NEUTRAL: YapFactKind[] = [
  'url',
  'email',
  'mention',
  'money',
  'percent',
  'number',
  'time',
];

/**
 * A translation changes every word, so only what survives translation is
 * compared: figures, times, links, addresses and @mentions, lost or invented.
 * (Names, weekdays and the sense of each sentence cannot be checked here.)
 */
export function translationProblems(source: string, output: string): string[] {
  const lost = missingEntityFacts(source, output)
    .filter((fact) => LANGUAGE_NEUTRAL.includes(fact.kind))
    .map((fact) => fact.text);
  const added = unsupportedFacts(source, output)
    .filter((fact) => LANGUAGE_NEUTRAL.includes(fact.kind))
    .map((fact) => `added: ${fact.text}`);
  return [...lost, ...added];
}
