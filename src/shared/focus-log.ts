// The focus log: what you did, by day and by week. Pure, so the sums and the
// words can be tested without a window. Days are days on this Mac's clock.

import { lengthWords } from './focus.ts';
import type { Focus, FocusCategory } from './focus.ts';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Midnight at the start of the day `at` is in. */
export function dayStart(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** The day `days` after (or before) the day that starts at `day`. Safe across a clock change. */
export function addDays(day: number, days: number): number {
  const date = new Date(day);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

/** Midnight at the start of the Monday of the week `at` is in. */
export function weekStart(at: number): number {
  const day = dayStart(at);
  // getDay counts from Sunday; a week here starts on Monday.
  return addDays(day, -((new Date(day).getDay() + 6) % 7));
}

/** How long a focus lasted. A running one has no length yet. */
export function spentMs(focus: Focus): number {
  return focus.endedAt === null ? 0 : Math.max(0, focus.endedAt - focus.startedAt);
}

export interface LogFilter {
  /** Only this category, or null for all */
  categoryId: string | null;
  /** Only focuses with this tag, or null for all */
  tag: string | null;
}

export const NO_FILTER: LogFilter = { categoryId: null, tag: null };

/** A share of some time: one category's, or with null the time that has no category. */
export interface LogPart {
  categoryId: string | null;
  ms: number;
}

export interface LogDay {
  /** Midnight at the start of the day */
  day: number;
  /** The day's focuses, earliest first */
  focuses: Array<Focus>;
  totalMs: number;
  /** The day's time by category, in the categories' order, no category last */
  parts: Array<LogPart>;
}

function partsOf(
  focuses: ReadonlyArray<Focus>,
  categories: ReadonlyArray<FocusCategory>,
): Array<LogPart> {
  const sums = new Map<string | null, number>();
  for (const focus of focuses) {
    sums.set(focus.categoryId, (sums.get(focus.categoryId) ?? 0) + spentMs(focus));
  }
  const ordered = [...categories].sort((a, b) => a.position - b.position);
  const parts: Array<LogPart> = ordered.flatMap((category) => {
    const ms = sums.get(category.id);
    return ms === undefined ? [] : [{ categoryId: category.id, ms }];
  });
  const none = sums.get(null);
  return none === undefined ? parts : [...parts, { categoryId: null, ms: none }];
}

/**
 * The log as days, newest first. A focus belongs to the day it started on. A
 * focus whose category has been deleted counts as having none.
 */
export function logDays(
  log: ReadonlyArray<Focus>,
  categories: ReadonlyArray<FocusCategory>,
  filter: LogFilter = NO_FILTER,
): Array<LogDay> {
  const known = new Set(categories.map((category) => category.id));
  const byDay = new Map<number, Array<Focus>>();
  for (const logged of log) {
    if (logged.endedAt === null) {
      continue;
    }
    const categoryId =
      logged.categoryId !== null && known.has(logged.categoryId) ? logged.categoryId : null;
    const focus = categoryId === logged.categoryId ? logged : { ...logged, categoryId };
    const wanted =
      (filter.categoryId === null || focus.categoryId === filter.categoryId) &&
      (filter.tag === null || focus.tags.includes(filter.tag));
    if (wanted) {
      const day = dayStart(focus.startedAt);
      byDay.set(day, [...(byDay.get(day) ?? []), focus]);
    }
  }
  return [...byDay.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([day, unordered]) => {
      const focuses = [...unordered].sort((a, b) => a.startedAt - b.startedAt);
      return {
        day,
        focuses,
        totalMs: focuses.reduce((sum, focus) => sum + spentMs(focus), 0),
        parts: partsOf(focuses, categories),
      };
    });
}

export interface LogWeek {
  /** Midnight at the start of its Monday */
  start: number;
  /** Its days that have a focus, newest first */
  days: Array<LogDay>;
  totalMs: number;
  /** How many focuses */
  count: number;
}

/** The days as weeks, newest first. A week with no focus is left out. */
export function logWeeks(days: ReadonlyArray<LogDay>): Array<LogWeek> {
  const weeks: Array<LogWeek> = [];
  for (const day of days) {
    const start = weekStart(day.day);
    const last = weeks.at(-1);
    if (last !== undefined && last.start === start) {
      last.days.push(day);
      last.totalMs += day.totalMs;
      last.count += day.focuses.length;
    } else {
      weeks.push({ start, days: [day], totalMs: day.totalMs, count: day.focuses.length });
    }
  }
  return weeks;
}

export interface WeekBar {
  day: number;
  /** One letter for the day: M T W T F S S */
  letter: string;
  totalMs: number;
  parts: Array<LogPart>;
}

/** The seven days of the week that starts at `start`, Monday first, each with its time. */
export function weekBars(days: ReadonlyArray<LogDay>, start: number): Array<WeekBar> {
  return Array.from({ length: 7 }, (_unused, index) => {
    const day = addDays(start, index);
    const found = days.find((candidate) => candidate.day === day);
    return {
      day,
      letter: (WEEKDAYS[new Date(day).getDay()] ?? '?').slice(0, 1),
      totalMs: found?.totalMs ?? 0,
      parts: found?.parts ?? [],
    };
  });
}

/** "Thu 10 Dec" */
export function shortDay(day: number): string {
  const date = new Date(day);
  const weekday = (WEEKDAYS[date.getDay()] ?? '').slice(0, 3);
  const month = (MONTHS[date.getMonth()] ?? '').slice(0, 3);
  return `${weekday} ${date.getDate()} ${month}`;
}

/** "Today, Fri 11 Dec", "Yesterday, Thu 10 Dec", "Wed 9 Dec": a day in the list of days. */
export function dayLabel(day: number, now: number): string {
  const today = dayStart(now);
  if (day === today) {
    return `Today, ${shortDay(day)}`;
  }
  return day === addDays(today, -1) ? `Yesterday, ${shortDay(day)}` : shortDay(day);
}

/** "Thursday 10 December": a day as the heading of its page. */
export function dayTitle(day: number): string {
  const date = new Date(day);
  return `${WEEKDAYS[date.getDay()] ?? ''} ${date.getDate()} ${MONTHS[date.getMonth()] ?? ''}`;
}

/** "This week", "Last week", "Week of 23 Nov" */
export function weekLabel(start: number, now: number): string {
  const thisWeek = weekStart(now);
  if (start === thisWeek) {
    return 'This week';
  }
  if (start === addDays(thisWeek, -7)) {
    return 'Last week';
  }
  const date = new Date(start);
  return `Week of ${date.getDate()} ${(MONTHS[date.getMonth()] ?? '').slice(0, 3)}`;
}

/** "9 focuses", "1 focus" */
export function focusCount(count: number): string {
  return count === 1 ? '1 focus' : `${count} focuses`;
}

/** The day's focuses of one category, a thing you came back to several times as one line. */
function linesOf(focuses: ReadonlyArray<Focus>): Array<string> {
  const sums = new Map<string, { name: string; ms: number }>();
  for (const focus of focuses) {
    const key = focus.name.toLocaleLowerCase();
    const sum = sums.get(key) ?? { name: focus.name, ms: 0 };
    sums.set(key, { name: sum.name, ms: sum.ms + spentMs(focus) });
  }
  return [...sums.values()].map((sum) => `- ${sum.name} (${lengthWords(sum.ms)})`);
}

/**
 * A day as plain text, to paste into a daily or a note: its total, then its
 * focuses by category. A day with no categories at all is one plain list.
 */
export function copyDay(day: LogDay, categories: ReadonlyArray<FocusCategory>): string {
  const heading = `${shortDay(day.day)} · ${lengthWords(day.totalMs)}`;
  const [only] = day.parts;
  if (day.parts.length === 1 && only?.categoryId === null) {
    return [heading, '', ...linesOf(day.focuses)].join('\n');
  }
  const blocks = day.parts.map((part) => {
    const name =
      categories.find((category) => category.id === part.categoryId)?.name ?? 'No category';
    const lines = linesOf(day.focuses.filter((focus) => focus.categoryId === part.categoryId));
    return [`${name} · ${lengthWords(part.ms)}`, ...lines].join('\n');
  });
  return [heading, ...blocks].join('\n\n');
}
