import { describe, expect, it } from 'vitest';
import {
  afterAway,
  ASK_AFTER_MS,
  categoryCounts,
  checkCategoryName,
  completeTag,
  endNoticeWords,
  endsAt,
  focusClock,
  focusStrip,
  menuBarFocus,
  freshLinks,
  isOver,
  isPresent,
  knownTags,
  lastChoice,
  lengthWords,
  nextColour,
  overMs,
  parseFocusName,
  plannedEnd,
  recentFocuses,
  remainingMs,
  tagSuggestions,
  whatToAsk,
  writeFocusName,
} from './focus.ts';
import type { AskInputs, Focus, FocusCategory } from './focus.ts';

const MIN = 60_000;
/** Ten past two in the afternoon, on this Mac's clock. */
const START = new Date(2026, 11, 10, 14, 10).getTime();

function focus(changed: Partial<Focus> = {}): Focus {
  return {
    id: 'a',
    name: 'Fix preset sync',
    tags: [],
    categoryId: null,
    links: [],
    startedAt: START,
    minutes: 45,
    endedAt: null,
    frozenAt: null,
    ...changed,
  };
}

const work: FocusCategory = { id: 'w', name: 'EF work', colour: 'violet', position: 0 };
const own: FocusCategory = { id: 'l', name: 'longo.', colour: 'teal', position: 1 };

describe('the name as typed', () => {
  it('takes the words that start with # out as tags', () => {
    expect(parseFocusName('Review hero blok PR #review #Backpack')).toEqual({
      name: 'Review hero blok PR',
      tags: ['review', 'backpack'],
    });
  });

  it('finds a tag anywhere in the line, once', () => {
    expect(parseFocusName('#deps  Dependabot   triage #deps')).toEqual({
      name: 'Dependabot triage',
      tags: ['deps'],
    });
  });

  it('leaves the number of an issue in the name', () => {
    expect(parseFocusName('Fix #123 #backpack')).toEqual({ name: 'Fix #123', tags: ['backpack'] });
    expect(parseFocusName('#4521').name).toBe('#4521');
  });

  it('leaves a # inside a word alone', () => {
    expect(parseFocusName('Fix issue#12 and C# build')).toEqual({
      name: 'Fix issue#12 and C# build',
      tags: [],
    });
  });

  it('has no name when only tags were typed', () => {
    expect(parseFocusName('  #review ').name).toBe('');
  });

  it('writes a name and its tags back as one line', () => {
    expect(writeFocusName('Release 0.2.4', ['release'])).toBe('Release 0.2.4 #release');
    expect(writeFocusName('Pay the car insurance', [])).toBe('Pay the car insurance');
  });
});

describe('the time a focus has', () => {
  it('counts down to its end and then counts over', () => {
    const running = focus();
    expect(plannedEnd(running)).toBe(START + 45 * MIN);
    expect(remainingMs(running, START + 27 * MIN)).toBe(18 * MIN);
    expect(isOver(running, START + 44 * MIN)).toBe(false);
    expect(isOver(running, START + 45 * MIN)).toBe(true);
    expect(overMs(running, START + 60 * MIN)).toBe(15 * MIN);
  });

  it('stops counting over where the app left off', () => {
    const frozen = focus({ frozenAt: START + 50 * MIN });
    expect(focusClock(frozen, START + 600 * MIN)).toBe(START + 50 * MIN);
    expect(overMs(frozen, START + 600 * MIN)).toBe(5 * MIN);
  });

  it('still runs to its end if the app left before that', () => {
    const frozen = focus({ frozenAt: START + 20 * MIN });
    expect(focusClock(frozen, START + 30 * MIN)).toBe(START + 30 * MIN);
    expect(overMs(frozen, START + 600 * MIN)).toBe(0);
    expect(isOver(frozen, START + 600 * MIN)).toBe(true);
  });

  it('ends with the time over, or at the length chosen', () => {
    const running = focus();
    expect(endsAt(running, START + 60 * MIN, true)).toBe(START + 60 * MIN);
    expect(endsAt(running, START + 60 * MIN, false)).toBe(START + 45 * MIN);
  });

  it('ends now when it is finished before its time, either way', () => {
    const running = focus();
    expect(endsAt(running, START + 20 * MIN, true)).toBe(START + 20 * MIN);
    expect(endsAt(running, START + 20 * MIN, false)).toBe(START + 20 * MIN);
  });
});

describe('the app having been away', () => {
  it('changes nothing if it is back before the focus ends', () => {
    const running = focus();
    expect(afterAway(running, START + 10 * MIN, START + 30 * MIN)).toBe(running);
  });

  it('stops the count where it left off if the time ran out meanwhile', () => {
    const back = afterAway(focus(), START + 50 * MIN, START + 900 * MIN);
    expect(back.frozenAt).toBe(START + 50 * MIN);
  });

  it('does not move a count that has already stopped', () => {
    const frozen = focus({ frozenAt: START + 50 * MIN });
    expect(afterAway(frozen, START + 70 * MIN, START + 900 * MIN)).toBe(frozen);
  });
});

describe('lengths of time in words', () => {
  it('says minutes, hours, or both', () => {
    expect(lengthWords(25 * MIN)).toBe('25 min');
    expect(lengthWords(60 * MIN)).toBe('1 h');
    expect(lengthWords(340 * MIN)).toBe('5 h 40 min');
    expect(lengthWords(365 * MIN)).toBe('6 h 05 min');
    expect(lengthWords(20_000)).toBe('0 min');
  });
});

describe('the row at the top of the sidebar', () => {
  it('asks, and says for how long there has been no focus', () => {
    expect(focusStrip(null, null, START + 20_000, START)).toMatchObject({
      state: 'none',
      title: 'What are you focusing on?',
      detail: 'No focus set',
    });
    expect(focusStrip(null, null, START + 6 * MIN, START).detail).toBe('No focus for 6 min');
  });

  it('turns to drifting after a quarter of an hour', () => {
    expect(focusStrip(null, null, START + ASK_AFTER_MS - 1, START).state).toBe('none');
    expect(focusStrip(null, null, START + ASK_AFTER_MS, START)).toMatchObject({
      state: 'drifting',
      detail: 'No focus for 15 min',
    });
  });

  it('says what the focus is, its category, when it ends and how long is left', () => {
    expect(focusStrip(focus(), 'EF work', START + 27 * MIN, 0)).toEqual({
      state: 'focusing',
      title: 'Fix preset sync',
      detail: 'EF work · until 14:55',
      time: '18 min',
      left: 0.4,
    });
    expect(focusStrip(focus(), null, START, 0).detail).toBe('Until 14:55');
  });

  it('counts whole minutes, and never says 0 while it runs', () => {
    expect(focusStrip(focus(), null, START + 44 * MIN + 30_000, 0).time).toBe('1 min');
    expect(focusStrip(focus(), null, START + 30_000, 0).time).toBe('45 min');
  });

  it('says the time is up, and how far over', () => {
    expect(focusStrip(focus(), 'EF work', START + 45 * MIN + 10_000, 0)).toMatchObject({
      state: 'over',
      detail: 'Time is up, still counting',
      time: 'now',
    });
    expect(focusStrip(focus(), null, START + 60 * MIN + 40_000, 0).time).toBe('15 min over');
    const frozen = focus({ frozenAt: START + 50 * MIN });
    expect(focusStrip(frozen, null, START + 900 * MIN, 0)).toMatchObject({
      detail: 'Time is up',
      time: '5 min over',
    });
  });
});

const titleOf = (name: string) => menuBarFocus(focus({ name }), START)?.title;

describe('the focus in the menu bar', () => {
  it('says the name and the time left, and has the whole name to show', () => {
    expect(menuBarFocus(focus(), START + 27 * MIN)).toEqual({
      title: `${focus().name} · 18 min`,
      name: focus().name,
      over: false,
      left: 18 / 45,
    });
  });

  it('says nothing with no focus', () => {
    expect(menuBarFocus(null, START)).toBeNull();
  });

  it('counts up once the time is over', () => {
    expect(menuBarFocus(focus(), START + 60 * MIN)).toMatchObject({
      title: `${focus().name} · 15 min over`,
      over: true,
      left: 0,
    });
  });

  it('cuts a name that is longer than 24 letters', () => {
    expect(titleOf('Review the migration plan')).toBe('Review the migration pl… · 45 min');
    expect(titleOf('Review the migration pla')).toBe('Review the migration pla · 45 min');
    // No space is left hanging, and a letter made of two halves is never cut in two.
    expect(titleOf('Write the release notes today')).toBe('Write the release notes… · 45 min');
    expect(titleOf('🚀'.repeat(30))).toBe(`${'🚀'.repeat(23)}… · 45 min`);
  });
});

describe('when the app asks by itself', () => {
  const quiet: AskInputs = {
    now: START + 20 * MIN,
    current: null,
    withoutSince: START,
    snoozedUntil: 0,
    lastKeyAt: START,
    busy: false,
    present: true,
    asks: true,
  };

  it('asks after a quarter of an hour with no focus', () => {
    expect(whatToAsk(quiet)).toBe('focus');
    expect(whatToAsk({ ...quiet, now: START + 14 * MIN })).toBeNull();
  });

  it('does not ask while you are typing, busy, or have said not now', () => {
    expect(whatToAsk({ ...quiet, lastKeyAt: quiet.now - 2000 })).toBeNull();
    expect(whatToAsk({ ...quiet, busy: true })).toBeNull();
    expect(whatToAsk({ ...quiet, snoozedUntil: quiet.now + 1 })).toBeNull();
  });

  it('does not ask while you are away, about either thing', () => {
    expect(whatToAsk({ ...quiet, present: false })).toBeNull();
    const over = { ...quiet, current: focus(), now: START + 70 * MIN };
    expect(whatToAsk({ ...over, present: false })).toBeNull();
    expect(whatToAsk(over)).toBe('over');
  });

  it('counts you as there while the window is in front and you used it a moment ago', () => {
    expect(isPresent(START + 30_000, START, true)).toBe(true);
    expect(isPresent(START + 30_000, START, false)).toBe(false);
    expect(isPresent(START + 90_000, START, true)).toBe(false);
  });

  it('does not ask about no focus with the setting off', () => {
    expect(whatToAsk({ ...quiet, asks: false })).toBeNull();
  });

  it('asks what is next once a focus is over its time, whatever the setting', () => {
    const over = { ...quiet, current: focus(), now: START + 46 * MIN, asks: false };
    expect(whatToAsk(over)).toBe('over');
    expect(whatToAsk({ ...over, now: START + 40 * MIN })).toBeNull();
    expect(whatToAsk({ ...over, lastKeyAt: over.now - 1000 })).toBeNull();
  });
});

describe('what the dialog offers', () => {
  const log = [
    focus({ id: '1', name: 'Fix preset sync', categoryId: 'w', startedAt: START }),
    focus({ id: '2', name: 'Release 0.2.4', tags: ['release'], startedAt: START + 1 }),
    focus({ id: '3', name: 'fix preset sync', tags: ['backpack'], startedAt: START + 2 }),
    focus({ id: '4', name: 'Split panes', tags: ['design', 'release'], startedAt: START + 3 }),
    focus({ id: '5', name: 'Links', categoryId: 'l', minutes: 55, startedAt: START + 4 }),
  ];

  it('lists the last few different things, newest first', () => {
    expect(recentFocuses(log).map((recent) => recent.name)).toEqual([
      'Links',
      'Split panes',
      'fix preset sync',
    ]);
  });

  it('knows every tag, the most used first', () => {
    expect(knownTags(log)).toEqual(['release', 'backpack', 'design']);
  });

  it('offers the tags that start like the one being typed', () => {
    const known = ['release', 'review', 'backpack'];
    expect(tagSuggestions('Ship it #re', known)).toEqual(['release', 'review']);
    expect(tagSuggestions('Ship it #', known)).toEqual(['release', 'review', 'backpack']);
    expect(tagSuggestions('Ship it #release', known)).toEqual([]);
    expect(tagSuggestions('Ship it #review #re', known)).toEqual(['release']);
    expect(tagSuggestions('Ship it', known)).toEqual([]);
  });

  it('finishes the tag being typed', () => {
    expect(completeTag('Ship it #re', 'release')).toBe('Ship it #release ');
    expect(completeTag(`${'x'.repeat(396)} #re`, 'release')).toHaveLength(400);
    expect(tagSuggestions('Fix #12', ['12factor'])).toEqual([]);
  });

  it('starts from the length and category of the focus before', () => {
    expect(lastChoice([], null)).toEqual({ minutes: 45, categoryId: null });
    expect(lastChoice(log.slice(0, 1), null)).toEqual({ minutes: 45, categoryId: 'w' });
    // A length that minutes were added to is not one of the four.
    expect(lastChoice(log, null)).toEqual({ minutes: 45, categoryId: 'l' });
    expect(lastChoice(log, focus({ minutes: 25 }))).toEqual({ minutes: 25, categoryId: null });
  });

  it('counts the focuses in each category', () => {
    expect([...categoryCounts(log).entries()]).toEqual([
      ['w', 1],
      ['l', 1],
    ]);
  });
});

describe('categories', () => {
  it('needs a name, and one no other category has', () => {
    expect(checkCategoryName('  ', [work], null)).toEqual({
      ok: false,
      problem: { kind: 'empty' },
    });
    expect(checkCategoryName('ef WORK', [work], null)).toEqual({
      ok: false,
      problem: { kind: 'taken', by: 'EF work' },
    });
    expect(checkCategoryName(' Personal ', [work], null)).toEqual({ ok: true, name: 'Personal' });
  });

  it('lets a category keep its own name', () => {
    expect(checkCategoryName('EF Work', [work, own], 'w')).toEqual({ ok: true, name: 'EF Work' });
  });

  it('gives a new one the first colour not taken', () => {
    expect(nextColour([])).toBe('violet');
    expect(nextColour([work, own])).toBe('pink');
  });
});

describe('linked sessions', () => {
  it('take the names their sessions have now, and keep the name of one that closed', () => {
    const links = [
      { sessionId: 's1', name: 'zsh', group: null },
      { sessionId: 's2', name: 'Dependabot triage', group: 'Backpack' },
    ];
    const open = [{ sessionId: 's1', name: 'Fix preset sync', group: 'Backpack' }];
    expect(freshLinks(links, open)).toEqual([
      { sessionId: 's1', name: 'Fix preset sync', group: 'Backpack' },
      { sessionId: 's2', name: 'Dependabot triage', group: 'Backpack' },
    ]);
  });

  it('keep no more of a name, and no more sessions, than can be saved', () => {
    const long = [{ sessionId: 's1', name: 'x'.repeat(500), group: 'y'.repeat(500) }];
    expect(freshLinks(long, [])[0]).toMatchObject({
      name: 'x'.repeat(200),
      group: 'y'.repeat(200),
    });
    const many = Array.from({ length: 60 }, (_unused, index) => ({
      sessionId: `s${index}`,
      name: 'zsh',
      group: null,
    }));
    expect(freshLinks(many, [])).toHaveLength(50);
  });
});

describe('the notification when the time is up', () => {
  it('names the focus and its length', () => {
    expect(endNoticeWords(focus())).toEqual({
      title: 'Time is up: Fix preset sync',
      body: '45 min done. It keeps counting until you say what is next.',
    });
  });
});
