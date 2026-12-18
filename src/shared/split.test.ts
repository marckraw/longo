import { describe, expect, it } from 'vitest';
import {
  choose,
  evenShares,
  fitShares,
  folds,
  fromPair,
  goToward,
  hasRoomNextTo,
  inOneSection,
  lineAt,
  listedUnits,
  membersOf,
  movedLine,
  nextSession,
  openNextTo,
  otherSessions,
  othersOf,
  pairOf,
  paneFloor,
  paneLeast,
  placeOf,
  putHere,
  restoredSplits,
  sessionsOf,
  shownSplit,
  splitOf,
  takenOut,
  toggleAlone,
  wholeSizes,
  withoutEnded,
  withShares,
} from './split.ts';
import type { Shown, Split, SplitWay } from './split.ts';

/** A split from the sessions of its sides, everything even: `[['a'], ['b', 'c']]`. */
function laid(way: SplitWay, sides: Array<Array<string>>): Split {
  return {
    way,
    alone: false,
    sides: sides.map((ids) => ({
      share: 1 / sides.length,
      panes: ids.map((id) => ({ id, share: 1 / ids.length })),
    })),
  };
}

/** Which sessions a split's sides hold, without the shares. */
function shape(split: Split | null): { way: SplitWay; sides: Array<Array<string>> } | null {
  return split === null
    ? null
    : { way: split.way, sides: split.sides.map((side) => side.panes.map((pane) => pane.id)) };
}

/** Shares to four places, so that sums of parts can be compared. */
function rounded(parts: ReadonlyArray<number>): Array<number> {
  return parts.map((part) => Math.round(part * 10_000) / 10_000);
}

/** A split's shares to four places: the sides', then each side's panes'. */
function shares(split: Split | null): { sides: Array<number>; panes: Array<Array<number>> } | null {
  return split === null
    ? null
    : {
        sides: rounded(split.sides.map((side) => side.share)),
        panes: split.sides.map((side) => rounded(side.panes.map((pane) => pane.share))),
      };
}

// Two projects, each an agent and a shell, and a session with no split.
const ab = pairOf('a', 'b', 'beside');
const cd = fromPair({ first: 'c', second: 'd', way: 'below', share: 0.7, alone: false });
const both = [ab, cd];
const inA: Shown = { selectedId: 'a', splits: both };
const inB: Shown = { selectedId: 'b', splits: both };
const inE: Shown = { selectedId: 'e', splits: both };
const none: Shown = { selectedId: 'e', splits: [] };
// An agent on the left, and three commands in a column on the right.
const column = laid('beside', [['agent'], ['one', 'two', 'three']]);
const inAgent: Shown = { selectedId: 'agent', splits: [column] };
const inTwo: Shown = { selectedId: 'two', splits: [column] };

describe('which split a session is in', () => {
  it('says where its pane is, or that the split does not hold it', () => {
    expect(placeOf(ab, 'a')).toEqual({ side: 0, pane: 0 });
    expect(placeOf(ab, 'b')).toEqual({ side: 1, pane: 0 });
    expect(placeOf(column, 'three')).toEqual({ side: 1, pane: 2 });
    expect(placeOf(ab, 'c')).toBeNull();
    expect(placeOf(null, 'a')).toBeNull();
  });

  it('lists a split in pane order: side by side, and pane by pane', () => {
    expect(sessionsOf(column)).toEqual(['agent', 'one', 'two', 'three']);
  });

  it("finds a session's split and the sessions it is shown with", () => {
    expect(splitOf(both, 'd')).toBe(cd);
    expect(splitOf(both, 'e')).toBeNull();
    expect(membersOf(both, 'd')).toEqual(['c', 'd']);
    expect(membersOf(both, 'e')).toEqual(['e']);
    expect(othersOf([column], 'two')).toEqual(['agent', 'one', 'three']);
    expect(othersOf(both, 'e')).toEqual([]);
  });

  it('shows the split of the session you are in', () => {
    expect(shownSplit(inA)).toBe(ab);
    expect(shownSplit(inE)).toBeNull();
    expect(otherSessions(inA)).toEqual(['b']);
    expect(otherSessions(inB)).toEqual(['a']);
    expect(otherSessions(inE)).toEqual([]);
  });

  it('reads a pair of 0.8.1 as two sides of one pane each', () => {
    expect(shape(cd)).toEqual({ way: 'below', sides: [['c'], ['d']] });
    expect(shares(cd)).toEqual({ sides: [0.7, 0.3], panes: [[1], [1]] });
  });
});

describe('choosing a session', () => {
  it('shows its split with it, and leaves every split as it is', () => {
    const there = choose(inA, 'd');
    expect(there).toEqual({ selectedId: 'd', splits: both });
    expect(shownSplit(there)).toBe(cd);
  });

  it('shows a session with no split alone, and the split you left is still there', () => {
    const alone = choose(inA, 'e');
    expect(shownSplit(alone)).toBeNull();
    expect(shownSplit(choose(alone, 'b'))).toBe(ab);
  });
});

describe('opening a session next to this one', () => {
  it('makes a split of two, and takes you there', () => {
    expect(openNextTo(none, 'f', 'below')).toEqual({
      selectedId: 'f',
      splits: [pairOf('e', 'f', 'below')],
    });
  });

  it('does not put a session beside itself', () => {
    expect(openNextTo(none, 'e', 'beside')).toEqual(none);
    expect(openNextTo(inA, 'a', 'below')).toEqual(inA);
  });

  it('adds a pane to your side, across the way the sides lie', () => {
    const three = openNextTo(inB, 'e', 'below');
    expect(three.selectedId).toBe('e');
    expect(shape(shownSplit(three))).toEqual({ way: 'beside', sides: [['a'], ['b', 'e']] });
    expect(shares(shownSplit(three))).toEqual({ sides: [0.5, 0.5], panes: [[1], [0.5, 0.5]] });
    // And one more, under the one you are now in.
    const four = openNextTo(three, 'f', 'below');
    expect(shape(shownSplit(four))).toEqual({ way: 'beside', sides: [['a'], ['b', 'e', 'f']] });
    expect(shares(shownSplit(four))?.panes[1]).toEqual([0.3333, 0.3333, 0.3333]);
    // The other split is as it was.
    expect(splitOf(four.splits, 'c')).toBe(cd);
  });

  it('puts the new pane right after yours, not at the end', () => {
    const put = openNextTo(inTwo, 'new', 'below');
    expect(shape(shownSplit(put))?.sides[1]).toEqual(['one', 'two', 'new', 'three']);
  });

  it('makes a new side after yours, along the way the sides lie', () => {
    const three = openNextTo(inA, 'e', 'beside');
    expect(shape(shownSplit(three))).toEqual({ way: 'beside', sides: [['a'], ['e'], ['b']] });
    expect(shares(shownSplit(three))?.sides).toEqual([0.3333, 0.3333, 0.3333]);
    // From inside a column it is a new column, not a pane in this one.
    expect(shape(shownSplit(openNextTo(inTwo, 'new', 'beside')))).toEqual({
      way: 'beside',
      sides: [['agent'], ['one', 'two', 'three'], ['new']],
    });
  });

  it('gives the new one an even part, and the others keep their proportions', () => {
    const three = openNextTo({ selectedId: 'd', splits: [cd] }, 'e', 'below');
    expect(shape(shownSplit(three))).toEqual({ way: 'below', sides: [['c'], ['d'], ['e']] });
    expect(shares(shownSplit(three))?.sides).toEqual([0.4667, 0.2, 0.3333]);
  });

  it('takes a session out of the split it was in', () => {
    const taken = openNextTo(inA, 'c', 'below');
    expect(shape(shownSplit(taken))).toEqual({ way: 'beside', sides: [['a', 'c'], ['b']] });
    // Two were shown together there: the one that is left is on its own.
    expect(splitOf(taken.splits, 'd')).toBeNull();
    expect(taken.splits).toHaveLength(1);
  });

  it('moves a session that is already in your split', () => {
    // Of two, that turns them the other way, even again.
    const turned = openNextTo({ selectedId: 'c', splits: [cd] }, 'd', 'beside');
    expect(turned).toEqual({ selectedId: 'd', splits: [pairOf('c', 'd', 'beside')] });
    // Of more, its pane goes next to yours.
    const moved = openNextTo(inAgent, 'three', 'below');
    expect(shape(shownSplit(moved))).toEqual({
      way: 'beside',
      sides: [
        ['agent', 'three'],
        ['one', 'two'],
      ],
    });
  });

  it('shows them all again if you were looking at one alone', () => {
    const alone = toggleAlone(inA);
    expect(shownSplit(openNextTo(alone, 'e', 'below'))?.alone).toBe(false);
  });

  it('just goes there when you are in no session', () => {
    expect(openNextTo({ selectedId: null, splits: both }, 'a', 'beside')).toEqual(inA);
  });
});

describe('putting a session in the pane you are in', () => {
  it('takes your place in the split, and you go on without one', () => {
    const put = putHere(inTwo, 'e');
    expect(put.selectedId).toBe('e');
    expect(shape(shownSplit(put))).toEqual({
      way: 'beside',
      sides: [['agent'], ['one', 'e', 'three']],
    });
    expect(splitOf(put.splits, 'two')).toBeNull();
  });

  it('takes the session out of the split it came from', () => {
    const put = putHere(inB, 'c');
    expect(shape(shownSplit(put))).toEqual({ way: 'beside', sides: [['a'], ['c']] });
    expect(put.splits).toHaveLength(1);
  });

  it('is the same as going there with one pane, or for a session of your split', () => {
    expect(putHere(inE, 'c')).toEqual({ selectedId: 'c', splits: both });
    expect(putHere(inA, 'b')).toEqual(inB);
  });
});

describe('alone, resized, taken out', () => {
  it('shows one pane or all, and keeps the split', () => {
    const alone = toggleAlone(inA);
    expect(shownSplit(alone)).toEqual({ ...ab, alone: true });
    expect(toggleAlone(alone)).toEqual(inA);
    expect(toggleAlone(inE)).toEqual(inE);
  });

  it('gives the sides of the split on screen new shares, and no other split', () => {
    const moved = withShares(inA, null, [0.3, 0.7]);
    expect(shares(shownSplit(moved))?.sides).toEqual([0.3, 0.7]);
    expect(splitOf(moved.splits, 'c')).toBe(cd);
    expect(withShares(inE, null, [0.3, 0.7])).toEqual(inE);
  });

  it('gives the panes of one side new shares', () => {
    const moved = withShares(inTwo, 1, [0.5, 0.25, 0.25]);
    expect(shares(shownSplit(moved))).toEqual({
      sides: [0.5, 0.5],
      panes: [[1], [0.5, 0.25, 0.25]],
    });
  });

  it('changes nothing when there are not as many shares as things', () => {
    expect(withShares(inTwo, 1, [0.5, 0.5]).splits).toEqual([column]);
    expect(withShares(inTwo, null, [1]).splits).toEqual([column]);
  });

  it('takes one session out, and leaves the others together and you where you are', () => {
    const out = takenOut(inTwo, 'one');
    expect(out.selectedId).toBe('two');
    expect(shape(shownSplit(out))).toEqual({ way: 'beside', sides: [['agent'], ['two', 'three']] });
    expect(shares(shownSplit(out))?.panes[1]).toEqual([0.5, 0.5]);
    expect(takenOut(inA, 'e')).toEqual(inA);
  });

  it('ends a split that is down to one session', () => {
    expect(takenOut(inA, 'b')).toEqual({ selectedId: 'a', splits: [cd] });
  });

  it('turns what is left of one side into the sides, lying as they lay', () => {
    const out = takenOut(inTwo, 'agent');
    expect(shape(shownSplit(out))).toEqual({ way: 'below', sides: [['one'], ['two'], ['three']] });
    expect(shares(shownSplit(out))).toEqual({
      sides: [0.3333, 0.3333, 0.3333],
      panes: [[1], [1], [1]],
    });
  });
});

describe('moving between panes', () => {
  it('goes to the side that lies that way, and stops at the edge', () => {
    expect(goToward(inA, 'right')).toEqual(inB);
    expect(goToward(inB, 'right')).toEqual(inB);
    expect(goToward(inB, 'left')).toEqual(inA);
    expect(goToward(inE, 'right')).toEqual(inE);
  });

  it('moves along a split whose panes lie in one line with either pair of arrows', () => {
    expect(goToward(inA, 'down')).toEqual(inB);
    expect(goToward(inB, 'up')).toEqual(inA);
    const inC: Shown = { selectedId: 'c', splits: both };
    expect(goToward(inC, 'right').selectedId).toBe('d');
    expect(goToward(inC, 'down').selectedId).toBe('d');
  });

  it('moves up and down a column, and not out of it', () => {
    expect(goToward(inTwo, 'up').selectedId).toBe('one');
    expect(goToward(inTwo, 'down').selectedId).toBe('three');
    expect(goToward({ selectedId: 'three', splits: [column] }, 'down').selectedId).toBe('three');
    expect(goToward(inAgent, 'down').selectedId).toBe('agent');
    expect(goToward(inTwo, 'right').selectedId).toBe('two');
    expect(goToward(inTwo, 'left').selectedId).toBe('agent');
  });

  it('lands in the pane level with yours, or the one you were last in there', () => {
    expect(goToward(inAgent, 'right').selectedId).toBe('two');
    expect(goToward(inAgent, 'right', { one: 5, three: 9 }).selectedId).toBe('three');
  });

  it('says which session the next pane has, round to the first', () => {
    expect(nextSession(inAgent)).toBe('one');
    expect(nextSession({ selectedId: 'three', splits: [column] })).toBe('agent');
    expect(nextSession(inE)).toBeNull();
  });
});

describe('how a section of the sidebar lists its sessions', () => {
  it('lists a split as one unit, where its first session comes, in pane order', () => {
    expect(listedUnits(['x', 'b', 'y', 'a', 'e'], both)).toEqual([['x'], ['a', 'b'], ['y'], ['e']]);
    expect(listedUnits(['three', 'x', 'agent', 'two', 'one'], [column])).toEqual([
      ['agent', 'one', 'two', 'three'],
      ['x'],
    ]);
  });

  it('leaves a session whose split is not all in this section on its own', () => {
    expect(listedUnits(['a', 'c', 'e'], both)).toEqual([['a'], ['c'], ['e']]);
    expect(listedUnits(['agent', 'one', 'two'], [column])).toEqual([['agent'], ['one'], ['two']]);
    expect(listedUnits(['a', 'b'], [])).toEqual([['a'], ['b']]);
  });
});

describe('a split lives in one section', () => {
  const sections = new Map<string, string | null>([
    ['a', 'x'],
    ['b', 'x'],
    ['c', null],
    ['d', null],
  ]);

  it('keeps splits whose sessions are in the same group, or all in none', () => {
    expect(inOneSection(both, (id) => sections.get(id))).toBe(both);
  });

  it('ends a split whose sessions have come apart, or lost one', () => {
    expect(inOneSection(both, (id) => (id === 'b' ? null : sections.get(id)))).toEqual([cd]);
    expect(inOneSection(both, (id) => (id === 'd' ? undefined : sections.get(id)))).toEqual([ab]);
    expect(inOneSection([column], (id) => (id === 'three' ? 'x' : null))).toEqual([]);
  });
});

describe('sessions ending', () => {
  it('changes nothing while every session of a split is there', () => {
    expect(withoutEnded(inA, new Set(['a', 'b', 'c', 'd']))).toEqual(inA);
    expect(withoutEnded(inA, new Set(['a', 'b', 'c', 'd'])).splits).toBe(both);
  });

  it('ends a split of two that lost a session, and no other', () => {
    expect(withoutEnded(inA, new Set(['a', 'c', 'd']))).toEqual({ selectedId: 'a', splits: [cd] });
  });

  it('leaves the others of a bigger split together', () => {
    const left = withoutEnded(inAgent, new Set(['agent', 'one', 'three']));
    expect(left.selectedId).toBe('agent');
    expect(shape(shownSplit(left))).toEqual({
      way: 'beside',
      sides: [['agent'], ['one', 'three']],
    });
  });

  it('leaves you in the pane before the one that ended, or the one after', () => {
    expect(withoutEnded(inTwo, new Set(['agent', 'one', 'three'])).selectedId).toBe('one');
    expect(withoutEnded(inA, new Set(['b', 'c', 'd']))).toEqual({ selectedId: 'b', splits: [cd] });
    expect(withoutEnded(inTwo, new Set(['three'])).selectedId).toBe('three');
  });

  it('leaves it to the caller when yours had no split, or its split ended too', () => {
    expect(withoutEnded(inE, new Set(['a', 'b', 'c', 'd']))).toEqual({
      selectedId: null,
      splits: both,
    });
    expect(withoutEnded(inA, new Set(['c', 'd']))).toEqual({ selectedId: null, splits: [cd] });
  });
});

describe('splits read back after a restart', () => {
  it('keeps the sessions that came back, where there are two or more', () => {
    expect(restoredSplits(both, new Set(['a', 'b', 'c']))).toEqual([ab]);
    const [kept] = restoredSplits([column], new Set(['agent', 'two', 'three']));
    expect(shape(kept ?? null)).toEqual({ way: 'beside', sides: [['agent'], ['two', 'three']] });
  });

  it('leaves a session in the first split that names it, and in one pane of it', () => {
    const twice = laid('beside', [['a'], ['a', 'b']]);
    const again = laid('below', [['b'], ['c'], ['d']]);
    expect(
      restoredSplits([twice, again], new Set(['a', 'b', 'c', 'd'])).map((split) => shape(split)),
    ).toEqual([
      { way: 'beside', sides: [['a'], ['b']] },
      { way: 'below', sides: [['c'], ['d']] },
    ]);
  });

  it('keeps shares inside their range, and makes them add up', () => {
    const wild: Split = {
      way: 'beside',
      alone: false,
      sides: [
        { share: 7, panes: [{ id: 'a', share: 1 }] },
        { share: 1, panes: [{ id: 'b', share: 1 }] },
      ],
    };
    expect(shares(restoredSplits([wild], new Set(['a', 'b']))[0] ?? null)?.sides).toEqual([
      0.5, 0.5,
    ]);
  });
});

describe('room for panes', () => {
  const cell = { width: 7.8, height: 21 };
  const wide = paneFloor('beside', cell);
  const tall = paneFloor('below', cell);

  it('needs 80 columns across, as the designs say: 624 points, the space around them and the scrollbar', () => {
    expect(wide).toBe(624 + 48 + 14);
  });

  it('needs 5 rows and the pane bar down', () => {
    expect(tall).toBe(105 + 36 + 53);
    expect(paneLeast('below', cell)).toBe(tall);
  });

  it('lets a line leave a pane 50 columns across', () => {
    expect(paneLeast('beside', cell)).toBe(390 + 48 + 14);
  });

  it('folds two side by side when both cannot have their 80 columns', () => {
    expect(folds(ab, { width: 2 * wide + 1, height: 900 }, cell)).toBe(false);
    expect(folds(ab, { width: 2 * wide, height: 900 }, cell)).toBe(true);
  });

  it('folds a column when its panes cannot each have their rows', () => {
    const room = { width: 2 * wide + 1, height: 3 * tall + 2 };
    expect(folds(column, room, cell)).toBe(false);
    expect(folds(column, { ...room, height: room.height - 1 }, cell)).toBe(true);
    expect(folds(column, { ...room, width: room.width - 1 }, cell)).toBe(true);
  });

  it('asks nothing across of a side with one pane', () => {
    // Two stacked: only their rows count, however narrow the window.
    expect(folds(cd, { width: 300, height: 2 * tall + 1 }, cell)).toBe(false);
    expect(folds(cd, { width: 300, height: 2 * tall }, cell)).toBe(true);
  });

  it('needs 80 columns for each pane of a row', () => {
    const row = laid('below', [['agent'], ['one', 'two']]);
    expect(folds(row, { width: 2 * wide + 1, height: 900 }, cell)).toBe(false);
    expect(folds(row, { width: 2 * wide, height: 900 }, cell)).toBe(true);
  });

  it('opens a pane next to this one only while they all still fit', () => {
    const room = { width: 2 * wide + 1, height: 4 * tall + 3 };
    // A fourth pane in the column fits. A fifth would not, and neither would a third column.
    expect(hasRoomNextTo(inTwo, '', 'below', room, cell)).toBe(true);
    const four = openNextTo(inTwo, 'four', 'below');
    expect(hasRoomNextTo(four, '', 'below', room, cell)).toBe(false);
    expect(hasRoomNextTo(inTwo, '', 'beside', room, cell)).toBe(false);
  });

  it('always makes the first split, and adds to one that is folded already', () => {
    const small = { width: 800, height: 400 };
    expect(hasRoomNextTo(none, '', 'beside', small, cell)).toBe(true);
    expect(folds(column, small, cell)).toBe(true);
    expect(hasRoomNextTo(inTwo, '', 'below', small, cell)).toBe(true);
  });

  it('moves shares only as far as leaves each its least', () => {
    expect(fitShares([0.5, 0.5], 2001, 500)).toEqual([0.5, 0.5]);
    expect(fitShares([0.1, 0.9], 2001, 500)).toEqual([0.25, 0.75]);
    expect(fitShares([0.9, 0.1], 2001, 500)).toEqual([0.75, 0.25]);
    // Of three, the one that is short is made up from the other two, as they shared before.
    expect(rounded(fitShares([0.05, 0.57, 0.38], 1002, 200))).toEqual([0.2, 0.48, 0.32]);
  });

  it('is even when the room has not got the least for all', () => {
    expect(fitShares([0.9, 0.1], 900, 500)).toEqual([0.5, 0.5]);
    expect(fitShares([0, 0, 0], 3000, 100)).toEqual(evenShares(3));
  });

  it('gives one of two panes two thirds, in the narrowest room that shows two', () => {
    const room = 2 * wide + 1;
    const least = paneLeast('beside', cell);
    const [first = 0, second = 0] = fitShares([1, 0], room, least);
    expect(first).toBeGreaterThanOrEqual(2 / 3);
    // And the pane that gave way keeps its 50 columns.
    expect(second * (room - 1)).toBeCloseTo(least);
  });

  it('says where a line is', () => {
    expect(lineAt([0.5, 0.5], 0, 1001)).toBe(500);
    expect(lineAt([0.25, 0.25, 0.5], 1, 1002)).toBe(501);
  });

  it('moves a line between its two neighbours, and leaves the rest alone', () => {
    expect(rounded(movedLine([0.25, 0.25, 0.5], 0, 100, 1002, 50))).toEqual([0.1, 0.4, 0.5]);
    expect(rounded(movedLine([0.25, 0.25, 0.5], 1, 601, 1002, 50))).toEqual([0.25, 0.35, 0.4]);
  });

  it('stops a line where a neighbour is down to its least', () => {
    expect(rounded(movedLine([0.5, 0.5], 0, 5000, 1001, 200))).toEqual([0.8, 0.2]);
    expect(rounded(movedLine([0.5, 0.5], 0, -20, 1001, 200))).toEqual([0.2, 0.8]);
    expect(rounded(movedLine([0.25, 0.25, 0.5], 0, 900, 1002, 50))).toEqual([0.45, 0.05, 0.5]);
  });

  it('gives all but the last a size in whole points', () => {
    expect(wholeSizes([0.5, 0.5], 1440)).toEqual([720]);
    expect(wholeSizes([1 / 3, 1 / 3, 1 / 3], 1002)).toEqual([333, 333]);
    expect(wholeSizes([1], 900)).toEqual([]);
  });
});
