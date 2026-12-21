/**
 * What a Quew task card shows, worked out from values the row already has.
 * Display only: nothing here reads or writes task data. The wording and the
 * maths follow the Quewd task card (status line, countdown, time bar).
 */

export type QuewCardStatusKind =
  | 'not_started'
  | 'in_progress'
  | 'in_review'
  | 'completed'
  | 'canceled';

import { TZDate } from '@date-fns/tz';
import { endOfDay } from 'date-fns';

type DateInput = Date | string | number | null | undefined;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Milliseconds for a stored date; numbers below 1e12 are read as seconds. */
export function quewCardTimestamp(value: DateInput): number | null {
  if (value === null || value === undefined || value === '') return null;
  const time =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value < 1e12
          ? value * 1000
          : value
        : new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

type CardFormat = 'day' | 'time' | 'weekday' | 'monthDay';

const CARD_FORMATS: Record<CardFormat, Intl.DateTimeFormatOptions> = {
  day: { year: 'numeric', month: 'numeric', day: 'numeric' },
  time: { hour: 'numeric', minute: '2-digit' },
  weekday: { weekday: 'long' },
  monthDay: { month: 'short', day: 'numeric' },
};

// One formatter per format and time zone: every card reads these each minute.
const formatters = new Map<string, Intl.DateTimeFormat>();

function cardFormatter(format: CardFormat, timeZone?: string) {
  const key = `${format}|${timeZone ?? ''}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      ...CARD_FORMATS[format],
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

function dayNumber(date: Date, timeZone?: string) {
  const parts = cardFormatter('day', timeZone).formatToParts(date);
  const part = (type: string) =>
    Number(parts.find((row) => row.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
}

function cardTime(date: Date, timeZone?: string) {
  return cardFormatter('time', timeZone).format(date);
}

/** "today, 9:00 PM" / "tomorrow, 9:00 AM" / "Monday, 11:00 AM" / "Oct 30, 2:53 PM". */
export function quewCardRelativeDate(
  due: Date,
  now: number,
  timeZone?: string,
  wholeDay = false
) {
  const days = dayNumber(due, timeZone) - dayNumber(new Date(now), timeZone);
  // A date with no time of day reads as the day alone: "today", "Thursday".
  const time = wholeDay ? '' : `, ${cardTime(due, timeZone)}`;
  if (days === 0) return `today${time}`;
  if (days === 1) return `tomorrow${time}`;
  if (days >= 2 && days <= 6) {
    const weekday = cardFormatter('weekday', timeZone).format(due);
    return `${weekday}${time}`;
  }
  const day = cardFormatter('monthDay', timeZone).format(due);
  return `${day}${time}`;
}

/** The big line of the card: where the task stands. */
export function quewCardStatus(input: {
  status: QuewCardStatusKind | undefined;
  due?: DateInput;
  now: number;
  timeZone?: string;
  /** The due date has no time of day. */
  wholeDay?: boolean;
  /** The viewer asked for the work (owner, not an assignee): legacy's client side. */
  viewerIsClient?: boolean;
  /** When the work was completed: legacy reads "Completed Oct 30, 2:53 PM". */
  completedAt?: DateInput;
}): string {
  if (input.status === 'canceled') return 'Cancelled';
  if (input.status === 'completed') {
    const completed = quewCardTimestamp(input.completedAt ?? null);
    if (completed === null) return 'Completed';
    const date = new Date(completed);
    const day = cardFormatter('monthDay', input.timeZone).format(date);
    return `Completed ${day}, ${cardTime(date, input.timeZone)}`;
  }
  // Legacy (quew-card-status.ts): handed over reads "Delivered" to the one
  // doing the work and "Ready to review" to the one who asked for it.
  if (input.status === 'in_review')
    return input.viewerIsClient ? 'Ready to review' : 'Delivered';
  const due = quewCardTimestamp(input.due);
  if (due !== null && due <= input.now) return 'Late';
  if (input.status !== 'in_progress') return 'Not started';
  if (due === null) return 'In progress';
  return `Due ${quewCardRelativeDate(
    new Date(due),
    input.now,
    input.timeZone,
    input.wholeDay
  )}`;
}

/**
 * The instant a card counts down to. A due date with no time of day runs to
 * the end of its calendar day, wherever in that day it was stored (midnight
 * or 23:59), so a task due today is not late all day.
 */
export function quewCardDeadline(
  due: DateInput,
  hasTime: boolean,
  timeZone?: string
): number | null {
  const instant = quewCardTimestamp(due);
  if (instant === null || hasTime) return instant;
  const day = timeZone ? new TZDate(instant, timeZone) : new Date(instant);
  return endOfDay(day).getTime();
}

export interface QuewCountdown {
  overdue: boolean;
  /** Inside the last 12 hours, or past the deadline: shown in red. */
  urgent: boolean;
  days: number;
  hours: number;
  minutes: number;
}

/** Time left to (or since) the deadline, in the card's "0d | 4h | 12m" units. */
export function quewCountdown(
  due: DateInput,
  now: number
): QuewCountdown | null {
  const target = quewCardTimestamp(due);
  if (target === null || !Number.isFinite(now)) return null;
  const signed = target - now;
  const value = Math.abs(signed);
  return {
    overdue: signed <= 0,
    urgent: signed <= 12 * HOUR_MS,
    days: Math.floor(value / DAY_MS),
    hours: Math.floor((value % DAY_MS) / HOUR_MS),
    minutes: Math.floor((value % HOUR_MS) / 60_000),
  };
}

export interface QuewCardProgress {
  /** 0 to 100, how much of the bar is filled. */
  percent: number;
  tone: 'neutral' | 'active' | 'success' | 'destructive';
  /** False draws the empty track only. */
  hasFill: boolean;
  /**
   * The clipboard marker at the filled end. Off only while the task waits on
   * order requirements (no due date): legacy's "Ordered" card is the logo on
   * an empty track and nothing else.
   */
  marker: boolean;
}

/**
 * The time bar (legacy quew-time-progress.ts): the share of the window from
 * the start to the deadline that has passed. Closed tasks are full and green,
 * late ones full and red. With no due date the task waits on order
 * requirements: logo and empty track, no marker. A task not started yet (no
 * start date) has no window either: logo, marker and the empty track.
 */
export function quewCardProgress(input: {
  status: QuewCardStatusKind | undefined;
  start?: DateInput;
  due?: DateInput;
  now: number;
}): QuewCardProgress {
  if (input.status === 'canceled')
    return { percent: 0, tone: 'neutral', hasFill: false, marker: true };
  if (input.status === 'completed' || input.status === 'in_review')
    return { percent: 100, tone: 'success', hasFill: true, marker: true };
  const start = quewCardTimestamp(input.start);
  const due = quewCardTimestamp(input.due);
  if (due === null)
    return { percent: 0, tone: 'neutral', hasFill: false, marker: false };
  if (input.now >= due)
    return { percent: 100, tone: 'destructive', hasFill: true, marker: true };
  if (start === null || due <= start)
    return { percent: 0, tone: 'neutral', hasFill: false, marker: true };
  if (input.now < start)
    return { percent: 0, tone: 'neutral', hasFill: true, marker: true };
  const percent = Math.min(
    99,
    Math.max(0, ((input.now - start) / (due - start)) * 100)
  );
  return {
    percent: Math.round(percent * 10) / 10,
    tone: 'active',
    hasFill: true,
    marker: true,
  };
}
