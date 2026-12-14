import { describe, expect, it } from 'vitest';
import type { Focus, FocusCategory } from './focus.ts';
import {
  copyDay,
  dayLabel,
  dayStart,
  dayTitle,
  focusCount,
  logDays,
  logWeeks,
  weekBars,
  weekLabel,
  weekStart,
} from './focus-log.ts';

const MIN = 60_000;

/** A time on this Mac's clock in December 2026. The 7th is a Monday. */
function at(day: number, hour: number, minute = 0): number {
  return new Date(2026, 11, day, hour, minute).getTime();
}

let next = 0;
function logged(
  day: number,
  hour: number,
  minute: number,
  minutes: number,
  name: string,
  categoryId: string | null,
  tags: Array<string> = [],
): Focus {
  next += 1;
  const startedAt = at(day, hour, minute);
  return {
    id: String(next),
    name,
    tags,
    categoryId,
    links: [],
    startedAt,
    minutes,
    endedAt: startedAt + minutes * MIN,
    frozenAt: null,
  };
}

const work: FocusCategory = { id: 'w', name: 'EF work', colour: 'violet', position: 0 };
const own: FocusCategory = { id: 'l', name: 'longo.', colour: 'teal', position: 1 };
const personal: FocusCategory = { id: 'p', name: 'Personal', colour: 'pink', position: 2 };
const categories = [work, own, personal];

const thursday = [
  logged(10, 9, 5, 50, 'Fix preset sync', 'w'),
  logged(10, 10, 10, 25, 'Fix preset sync', 'w'),
  logged(10, 10, 45, 50, 'Dependabot triage', 'w', ['deps']),
  logged(10, 12, 40, 35, 'Review hero blok PR', 'w', ['review']),
  logged(10, 13, 30, 50, 'Festive logo swap', 'w'),
  logged(10, 14, 35, 25, 'Pay the car insurance', 'p'),
  logged(10, 15, 10, 50, 'Links in the terminal', 'l'),
  logged(10, 16, 15, 30, 'Release 0.2.4', 'l', ['release']),
  logged(10, 20, 30, 25, 'Split panes design', 'l', ['design']),
];
const log = [
  logged(11, 9, 0, 80, 'Fix preset sync', 'w'),
  ...thursday,
  logged(7, 9, 0, 150, 'Roomfinder', 'w'),
  logged(4, 9, 0, 60, 'Older work', 'w'),
  logged(4, 11, 0, 30, 'A thing with no category', null),
];

describe('days and weeks', () => {
  it('starts a day at midnight and a week on Monday', () => {
    expect(dayStart(at(10, 15, 10))).toBe(at(10, 0));
    expect(weekStart(at(10, 15, 10))).toBe(at(7, 0));
    expect(weekStart(at(7, 0))).toBe(at(7, 0));
    expect(weekStart(at(13, 23, 59))).toBe(at(7, 0));
  });
});

describe('the log by day', () => {
  it('lists the days newest first, each with its focuses in order', () => {
    const days = logDays(log, categories);
    expect(days.map((day) => day.day)).toEqual([at(11, 0), at(10, 0), at(7, 0), at(4, 0)]);
    expect(days[1]?.focuses.map((focus) => focus.name)).toEqual(
      thursday.map((focus) => focus.name),
    );
  });

  it('adds a day up, and splits it by category in the categories own order', () => {
    const day = logDays(log, categories)[1];
    expect(day?.totalMs).toBe(340 * MIN);
    expect(day?.parts).toEqual([
      { categoryId: 'w', ms: 210 * MIN },
      { categoryId: 'l', ms: 105 * MIN },
      { categoryId: 'p', ms: 25 * MIN },
    ]);
  });

  it('puts the time with no category last', () => {
    expect(logDays(log, categories)[3]?.parts).toEqual([
      { categoryId: 'w', ms: 60 * MIN },
      { categoryId: null, ms: 30 * MIN },
    ]);
  });

  it('counts a focus whose category was deleted as having none', () => {
    const day = logDays(log, [work, personal])[1];
    expect(day?.parts).toEqual([
      { categoryId: 'w', ms: 210 * MIN },
      { categoryId: 'p', ms: 25 * MIN },
      { categoryId: null, ms: 105 * MIN },
    ]);
  });

  it('leaves out a focus that is still running', () => {
    const running = { ...logged(12, 9, 0, 45, 'Now', 'w'), endedAt: null };
    expect(logDays([running], categories)).toEqual([]);
  });

  it('narrows to one category, to one tag, or to both', () => {
    const own10 = logDays(log, categories, { categoryId: 'l', tag: null });
    expect(own10.map((day) => day.day)).toEqual([at(10, 0)]);
    expect(own10[0]?.totalMs).toBe(105 * MIN);
    const release = logDays(log, categories, { categoryId: null, tag: 'release' });
    expect(release[0]?.focuses.map((focus) => focus.name)).toEqual(['Release 0.2.4']);
    expect(logDays(log, categories, { categoryId: 'w', tag: 'release' })).toEqual([]);
  });
});

describe('the log by week', () => {
  it('groups the days into weeks and adds each up', () => {
    const weeks = logWeeks(logDays(log, categories));
    expect(weeks.map((week) => [week.start, week.totalMs / MIN, week.count])).toEqual([
      [at(7, 0), 80 + 340 + 150, 11],
      [new Date(2026, 10, 30).getTime(), 90, 2],
    ]);
  });

  it('gives the week seven bars, Monday first, empty days included', () => {
    const bars = weekBars(logDays(log, categories), at(7, 0));
    expect(bars.map((bar) => bar.letter).join('')).toBe('MTWTFSS');
    expect(bars.map((bar) => bar.totalMs / MIN)).toEqual([150, 0, 0, 340, 80, 0, 0]);
  });
});

describe('the words of the log', () => {
  const now = at(11, 16);

  it('names today and yesterday, and other days by their date', () => {
    expect(dayLabel(at(11, 0), now)).toBe('Today, Fri 11 Dec');
    expect(dayLabel(at(10, 0), now)).toBe('Yesterday, Thu 10 Dec');
    expect(dayLabel(at(9, 0), now)).toBe('Wed 9 Dec');
    expect(dayTitle(at(10, 0))).toBe('Thursday 10 December');
  });

  it('names this week, last week, and older weeks by their Monday', () => {
    expect(weekLabel(at(7, 0), now)).toBe('This week');
    expect(weekLabel(new Date(2026, 10, 30).getTime(), now)).toBe('Last week');
    expect(weekLabel(new Date(2026, 10, 23).getTime(), now)).toBe('Week of 23 Nov');
  });

  it('counts focuses', () => {
    expect(focusCount(1)).toBe('1 focus');
    expect(focusCount(9)).toBe('9 focuses');
  });
});

describe('copying a day', () => {
  it('writes the day by category, a thing you came back to as one line', () => {
    const day = logDays(log, categories)[1];
    if (!day) {
      throw new Error('Expected Thursday');
    }
    expect(copyDay(day, categories)).toBe(
      [
        'Thu 10 Dec · 5 h 40 min',
        '',
        'EF work · 3 h 30 min',
        '- Fix preset sync (1 h 15 min)',
        '- Dependabot triage (50 min)',
        '- Review hero blok PR (35 min)',
        '- Festive logo swap (50 min)',
        '',
        'longo. · 1 h 45 min',
        '- Links in the terminal (50 min)',
        '- Release 0.2.4 (30 min)',
        '- Split panes design (25 min)',
        '',
        'Personal · 25 min',
        '- Pay the car insurance (25 min)',
      ].join('\n'),
    );
  });

  it('names the time with no category', () => {
    const day = logDays(log, categories)[3];
    if (!day) {
      throw new Error('Expected the 4th');
    }
    expect(copyDay(day, categories)).toBe(
      [
        'Fri 4 Dec · 1 h 30 min',
        '',
        'EF work · 1 h',
        '- Older work (1 h)',
        '',
        'No category · 30 min',
        '- A thing with no category (30 min)',
      ].join('\n'),
    );
  });

  it('is one plain list when nothing on the day has a category', () => {
    const day = logDays([logged(3, 9, 0, 25, 'Tidy the desk', null)], [])[0];
    if (!day) {
      throw new Error('Expected a day');
    }
    expect(copyDay(day, [])).toBe('Thu 3 Dec · 25 min\n\n- Tidy the desk (25 min)');
  });
});
