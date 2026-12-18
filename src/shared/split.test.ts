import { describe, expect, it } from 'vitest';
import {
  choose,
  fitShare,
  folds,
  goToPane,
  inOneSection,
  listedUnits,
  openNextTo,
  otherSession,
  paneFloor,
  paneLeast,
  paneName,
  paneOf,
  partnerOf,
  putHere,
  restoredSplits,
  shareAt,
  shownSplit,
  splitOf,
  toggleAlone,
  turned,
  unpaired,
  withoutEnded,
  withShare,
} from './split.ts';
import type { Shown, Split } from './split.ts';

// Two projects, each an agent and a shell, and a session with no pair.
const ab: Split = { first: 'a', second: 'b', way: 'beside', share: 0.5, alone: false };
const cd: Split = { first: 'c', second: 'd', way: 'below', share: 0.7, alone: false };
const pairs = [ab, cd];
const inA: Shown = { selectedId: 'a', splits: pairs };
const inB: Shown = { selectedId: 'b', splits: pairs };
const inE: Shown = { selectedId: 'e', splits: pairs };
const none: Shown = { selectedId: 'e', splits: [] };

describe('which pair a session is in', () => {
  it('names the pane, or says the pair does not hold it', () => {
    expect(paneOf(ab, 'a')).toBe('first');
    expect(paneOf(ab, 'b')).toBe('second');
    expect(paneOf(ab, 'c')).toBeNull();
    expect(paneOf(null, 'a')).toBeNull();
  });

  it("finds a session's pair and the session it is paired with", () => {
    expect(splitOf(pairs, 'd')).toBe(cd);
    expect(splitOf(pairs, 'e')).toBeNull();
    expect(partnerOf(pairs, 'c')).toBe('d');
    expect(partnerOf(pairs, 'e')).toBeNull();
  });

  it('shows the pair of the session you are in', () => {
    expect(shownSplit(inA)).toBe(ab);
    expect(shownSplit(inE)).toBeNull();
    expect(otherSession(inA)).toBe('b');
    expect(otherSession(inB)).toBe('a');
    expect(otherSession(inE)).toBeNull();
  });
});

describe('choosing a session', () => {
  it('shows its pair with it, and leaves every pair as it is', () => {
    const there = choose(inA, 'd');
    expect(there).toEqual({ selectedId: 'd', splits: pairs });
    expect(shownSplit(there)).toBe(cd);
  });

  it('shows a session with no pair alone, and the pair you left is still there', () => {
    const alone = choose(inA, 'e');
    expect(shownSplit(alone)).toBeNull();
    expect(shownSplit(choose(alone, 'b'))).toBe(ab);
  });
});

describe('opening a session next to this one', () => {
  it('makes a pair, and takes you there', () => {
    expect(openNextTo(none, 'f', 'below')).toEqual({
      selectedId: 'f',
      splits: [{ first: 'e', second: 'f', way: 'below', share: 0.5, alone: false }],
    });
  });

  it('does not put a session beside itself', () => {
    expect(openNextTo(none, 'e', 'beside')).toEqual(none);
    expect(openNextTo(inA, 'a', 'below')).toEqual(inA);
  });

  it('takes the place of the session in the other pane, which goes on without a pair', () => {
    const swapped = openNextTo(inA, 'e', 'beside');
    expect(swapped.selectedId).toBe('e');
    expect(splitOf(swapped.splits, 'a')).toEqual({ ...ab, second: 'e' });
    expect(splitOf(swapped.splits, 'b')).toBeNull();
    expect(splitOf(swapped.splits, 'c')).toBe(cd);
    // From the second pane, it takes the first.
    expect(splitOf(openNextTo(inB, 'e', 'beside').splits, 'b')).toEqual({ ...ab, first: 'e' });
  });

  it('takes a session out of the pair it was in', () => {
    const taken = openNextTo(inA, 'c', 'beside');
    expect(taken.splits).toEqual([{ ...ab, second: 'c' }]);
    expect(splitOf(taken.splits, 'd')).toBeNull();
  });

  it('only turns the pair when the session is already beside you', () => {
    expect(
      openNextTo({ selectedId: 'a', splits: [{ ...ab, alone: true }, cd] }, 'b', 'below'),
    ).toEqual({ selectedId: 'b', splits: [{ ...ab, way: 'below' }, cd] });
  });

  it('just goes there when you are in no session', () => {
    expect(openNextTo({ selectedId: null, splits: pairs }, 'a', 'beside')).toEqual(inA);
  });
});

describe('putting a session in the pane you are in', () => {
  it('takes your place in the pair, and you go on without one', () => {
    const put = putHere(inB, 'e');
    expect(put.selectedId).toBe('e');
    expect(splitOf(put.splits, 'a')).toEqual({ ...ab, second: 'e' });
    expect(splitOf(put.splits, 'b')).toBeNull();
  });

  it('is the same as going there with one pane, or for the session beside you', () => {
    expect(putHere(inE, 'c')).toEqual({ selectedId: 'c', splits: pairs });
    expect(putHere(inA, 'b')).toEqual(inB);
  });
});

describe('alone, turned, resized, unpaired', () => {
  it('shows one pane or both, and keeps the pair', () => {
    const alone = toggleAlone(inA);
    expect(shownSplit(alone)).toEqual({ ...ab, alone: true });
    expect(toggleAlone(alone)).toEqual(inA);
    expect(toggleAlone(inE)).toEqual(inE);
  });

  it('turns the pair on screen, with the line even again, and no other', () => {
    const stacked = turned({ selectedId: 'c', splits: pairs });
    expect(stacked.splits).toEqual([ab, { ...cd, way: 'beside', share: 0.5 }]);
  });

  it('moves the line of the pair on screen', () => {
    expect(withShare(inA, 0.3).splits).toEqual([{ ...ab, share: 0.3 }, cd]);
    expect(withShare(inE, 0.3)).toEqual(inE);
  });

  it('ends a pair, and leaves you where you are', () => {
    expect(unpaired(inA, 'b')).toEqual({ selectedId: 'a', splits: [cd] });
    expect(unpaired(inA, 'e')).toEqual(inA);
  });

  it('moves you to a pane of the pair on screen', () => {
    expect(goToPane(inA, 'second')).toEqual(inB);
    expect(goToPane(inB, 'second')).toEqual(inB);
    expect(goToPane(inE, 'second')).toEqual(inE);
  });

  it('calls a pane by where it is', () => {
    expect(paneName('beside', 'first')).toBe('left');
    expect(paneName('beside', 'second')).toBe('right');
    expect(paneName('below', 'first')).toBe('top');
    expect(paneName('below', 'second')).toBe('bottom');
  });
});

describe('how a section of the sidebar lists its sessions', () => {
  it('lists a pair as one unit, where its first session comes, in pane order', () => {
    expect(listedUnits(['x', 'b', 'y', 'a', 'e'], pairs)).toEqual([
      ['x'],
      ['a', 'b'],
      ['y'],
      ['e'],
    ]);
  });

  it('leaves a session whose pair is in another section on its own', () => {
    expect(listedUnits(['a', 'c', 'e'], pairs)).toEqual([['a'], ['c'], ['e']]);
    expect(listedUnits(['a', 'b'], [])).toEqual([['a'], ['b']]);
  });
});

describe('a pair lives in one section', () => {
  const sections = new Map<string, string | null>([
    ['a', 'x'],
    ['b', 'x'],
    ['c', null],
    ['d', null],
  ]);

  it('keeps pairs whose sessions are in the same group, or both in none', () => {
    expect(inOneSection(pairs, (id) => sections.get(id))).toBe(pairs);
  });

  it('ends a pair whose sessions have come apart, or lost one', () => {
    expect(inOneSection(pairs, (id) => (id === 'b' ? null : sections.get(id)))).toEqual([cd]);
    expect(inOneSection(pairs, (id) => (id === 'd' ? undefined : sections.get(id)))).toEqual([ab]);
  });
});

describe('sessions ending', () => {
  it('changes nothing while every paired session is there', () => {
    expect(withoutEnded(inA, new Set(['a', 'b', 'c', 'd']))).toEqual(inA);
    expect(withoutEnded(inA, new Set(['a', 'b', 'c', 'd'])).splits).toBe(pairs);
  });

  it('ends the pair that lost a session, and no other', () => {
    expect(withoutEnded(inA, new Set(['a', 'c', 'd']))).toEqual({ selectedId: 'a', splits: [cd] });
  });

  it('leaves you in the session yours was paired with', () => {
    expect(withoutEnded(inA, new Set(['b', 'c', 'd']))).toEqual({ selectedId: 'b', splits: [cd] });
  });

  it('leaves it to the caller when yours had no pair, or its pair ended too', () => {
    expect(withoutEnded(inE, new Set(['a', 'b', 'c', 'd']))).toEqual({
      selectedId: null,
      splits: pairs,
    });
    expect(withoutEnded(inA, new Set(['c', 'd']))).toEqual({ selectedId: null, splits: [cd] });
  });
});

describe('pairs read back after a restart', () => {
  it('keeps those whose sessions both came back', () => {
    expect(restoredSplits(pairs, new Set(['a', 'b', 'c']))).toEqual([ab]);
  });

  it('drops a pair of one session, and a second pair for a session that has one', () => {
    expect(
      restoredSplits(
        [{ ...ab, second: 'a' }, ab, { ...cd, first: 'b' }],
        new Set(['a', 'b', 'c', 'd']),
      ),
    ).toEqual([ab]);
  });

  it('keeps the share inside its range', () => {
    expect(restoredSplits([{ ...ab, share: 7 }], new Set(['a', 'b']))[0]?.share).toBe(1);
  });
});

describe('room for two panes', () => {
  const cell = { width: 7.8, height: 21 };

  it('needs 80 columns across, as the designs say: 624 points, the space around them and the scrollbar', () => {
    expect(paneFloor('beside', cell)).toBe(624 + 48 + 14);
  });

  it('needs 10 rows and the pane bar down', () => {
    expect(paneFloor('below', cell)).toBe(210 + 36 + 53);
  });

  it('folds when both cannot have that much', () => {
    expect(folds(1345, 672)).toBe(false);
    expect(folds(1344, 672)).toBe(true);
  });

  it('lets the line leave a pane 50 columns across', () => {
    expect(paneLeast('beside', cell)).toBe(390 + 48 + 14);
  });

  it('leaves a stacked pane the same 10 rows as before', () => {
    expect(paneLeast('below', cell)).toBe(paneFloor('below', cell));
  });

  it('gives one pane two thirds, in the narrowest room that shows two', () => {
    const room = 2 * paneFloor('beside', cell) + 1;
    const least = paneLeast('beside', cell);
    expect(folds(room, paneFloor('beside', cell))).toBe(false);
    expect(fitShare(1, room, least)).toBeGreaterThanOrEqual(2 / 3);
    expect(fitShare(0, room, least)).toBeLessThanOrEqual(1 / 3);
    // And the pane that gave way keeps its 50 columns.
    expect((1 - fitShare(1, room, least)) * (room - 1)).toBeCloseTo(least);
  });

  it('moves the line only as far as leaves both panes their least', () => {
    expect(fitShare(0.5, 2001, 500)).toBe(0.5);
    expect(fitShare(0.1, 2001, 500)).toBe(0.25);
    expect(fitShare(0.9, 2001, 500)).toBe(0.75);
  });

  it('is even when the room has not got the least for both', () => {
    expect(fitShare(0.9, 900, 500)).toBe(0.5);
  });

  it('turns a place in the room into a share', () => {
    expect(shareAt(500, 1001)).toBe(0.5);
    expect(shareAt(-20, 1001)).toBe(0);
    expect(shareAt(5000, 1001)).toBe(1);
  });
});
