// The rules of splits. A split is two or more sessions that are shown together.
// It belongs to its sessions, not to the window: going to any of them shows all
// of them, and there can be a split for every project you have open. Nothing
// here touches the window; it only says what is shown after each thing you can do.
//
// A split is laid out in two steps. Its sides lie beside each other, or one
// below the other. Each side is one pane, or several laid out the other way.
// So: an agent on the left and four commands in a column on the right; an agent
// on top and a row of commands under it; or two and two.

import type { SessionId } from './types.ts';

/** Which way things lie: beside each other, or one below the other. */
export type SplitWay = 'beside' | 'below';
/** Where an arrow key points. */
export type Toward = 'left' | 'right' | 'up' | 'down';

/** One pane of a split: whose it is, and how much of its side it has. */
export interface SplitPane {
  id: SessionId;
  /** Its part of its side's room, from 0 to 1. A side's panes add up to 1. */
  share: number;
}

/** One side of a split: a column where the sides lie beside each other, a row where they lie below. */
export interface SplitSide {
  /** Its part of the split's room, from 0 to 1. The sides add up to 1. */
  share: number;
  /** One pane, or several laid out the other way from the sides */
  panes: ReadonlyArray<SplitPane>;
}

/** Sessions that are shown together. A session is in one split at most. */
export interface Split {
  /** Which way the sides lie */
  way: SplitWay;
  sides: ReadonlyArray<SplitSide>;
  /** True while only the pane you are in is shown. The split is kept. */
  alone: boolean;
}

/** How a split of two was kept up to 0.8.1: a pair with one line. */
export interface OldPair {
  first: SessionId;
  second: SessionId;
  way: SplitWay;
  share: number;
  alone: boolean;
}

/** Where a pane is in its split: which side, and which pane of that side. */
export interface Place {
  side: number;
  pane: number;
}

/** What is on screen: the session you are in. Its split, if it has one, is shown with it. */
export interface Shown {
  selectedId: SessionId | null;
  splits: ReadonlyArray<Split>;
}

/** The size of one character of a terminal, in points. */
export interface CellSize {
  width: number;
  height: number;
}

/** The space the panes share, in points. */
export interface Room {
  width: number;
  height: number;
}

/**
 * Panes are shown together only where each can have this much. With less room
 * the split folds to one pane at a time.
 */
export const PANE_FLOOR = { cols: 80, rows: 5 } as const;
/**
 * How small a line can make one pane, to give its neighbour the rest. Fifty
 * columns leaves the other of two panes two thirds of the room, or more.
 */
export const PANE_LEAST = { cols: 50, rows: 5 } as const;
/** The line between two panes, in points. */
export const SPLIT_LINE = 1;
/** How far an arrow key moves a line: this much of the room its panes share. */
export const SHARE_STEP = 0.05;
/** More splits than this are not kept: far more than there are sessions to put in them. */
export const SPLITS_MAX = 200;
/** More sides in a split, or panes in a side, than this are not kept: far more than a window has room for. */
export const PANES_MAX = 12;
/**
 * What a pane has that is not columns or rows, in points: the space around its
 * terminal (24 each side, 36 above and below together), the 14 the terminal
 * keeps free for its scrollbar, and the bar above it.
 */
const PANE_EDGES = { across: 48 + 14, down: 36, bar: 53 } as const;

/** The other way. */
export function across(way: SplitWay): SplitWay {
  return way === 'beside' ? 'below' : 'beside';
}

/** A split's sessions in pane order: side by side, and pane by pane within a side. */
export function sessionsOf(split: Split): Array<SessionId> {
  return split.sides.flatMap((side) => side.panes.map((pane) => pane.id));
}

/** Where a session's pane is in a split, or null if the split does not hold it. */
export function placeOf(split: Split | null, id: SessionId | null): Place | null {
  if (split === null || id === null) {
    return null;
  }
  for (const [side, { panes }] of split.sides.entries()) {
    const pane = panes.findIndex((each) => each.id === id);
    if (pane !== -1) {
      return { side, pane };
    }
  }
  return null;
}

/** The split a session is in, or null if it has none. */
export function splitOf(splits: ReadonlyArray<Split>, id: SessionId | null): Split | null {
  return splits.find((split) => placeOf(split, id) !== null) ?? null;
}

/** The split on screen: the one the session you are in belongs to. */
export function shownSplit(shown: Shown): Split | null {
  return splitOf(shown.splits, shown.selectedId);
}

/** A session with the others of its split, in pane order. On its own if it has no split. */
export function membersOf(splits: ReadonlyArray<Split>, id: SessionId): Array<SessionId> {
  const split = splitOf(splits, id);
  return split === null ? [id] : sessionsOf(split);
}

/** The sessions a session is shown with. None if it has no split. */
export function othersOf(splits: ReadonlyArray<Split>, id: SessionId | null): Array<SessionId> {
  return id === null ? [] : membersOf(splits, id).filter((each) => each !== id);
}

/** The sessions in the panes you are not in. */
export function otherSessions(shown: Shown): Array<SessionId> {
  return othersOf(shown.splits, shown.selectedId);
}

/** As many even parts. */
export function evenShares(count: number): Array<number> {
  return Array.from({ length: count }, () => 1 / count);
}

/** The same parts, made to add up to 1. Even, if they come to nothing. */
function asShares(parts: ReadonlyArray<number>): Array<number> {
  const kept = parts.map((part) => (Number.isFinite(part) && part > 0 ? part : 0));
  const sum = kept.reduce((total, part) => total + part, 0);
  return sum > 0 ? kept.map((part) => part / sum) : evenShares(parts.length);
}

/** The same things, with their shares made to add up to 1. */
function sharing<T extends { share: number }>(items: ReadonlyArray<T>): Array<T> {
  const shares = asShares(items.map((item) => item.share));
  return items.map((item, index) => ({ ...item, share: shares[index] ?? 0 }));
}

/** One more among them. It gets an even part, and the others keep their proportions to each other. */
function withRoomFor<T extends { share: number }>(
  items: ReadonlyArray<T>,
  at: number,
  added: T,
): Array<T> {
  const part = 1 / (items.length + 1);
  const rest = sharing(items).map((item) => ({ ...item, share: item.share * (1 - part) }));
  return [...rest.slice(0, at), { ...added, share: part }, ...rest.slice(at)];
}

/**
 * A split put in order after sessions have left it. Empty sides go. With one
 * side left, its panes become the sides: they lie as they lay. With one pane
 * left there is no split.
 */
function inOrder(split: Split): Split | null {
  const sides = split.sides.filter((side) => side.panes.length > 0);
  const count = sides.reduce((sum, side) => sum + side.panes.length, 0);
  if (count < 2) {
    return null;
  }
  const [only] = sides;
  if (sides.length === 1 && only !== undefined) {
    return {
      way: across(split.way),
      alone: split.alone,
      sides: sharing(only.panes).map((pane) => ({
        share: pane.share,
        panes: [{ id: pane.id, share: 1 }],
      })),
    };
  }
  return {
    ...split,
    sides: sharing(sides).map((side) => ({ ...side, panes: sharing(side.panes) })),
  };
}

/** The splits without these sessions. A split nobody left is the same one as before. */
function withoutSessions(
  splits: ReadonlyArray<Split>,
  ids: ReadonlyArray<SessionId>,
): ReadonlyArray<Split> {
  if (!splits.some((split) => ids.some((id) => placeOf(split, id) !== null))) {
    return splits;
  }
  return splits.flatMap((split) => {
    if (!ids.some((id) => placeOf(split, id) !== null)) {
      return [split];
    }
    const left = inOrder({
      ...split,
      sides: split.sides.map((side) => ({
        ...side,
        panes: side.panes.filter((pane) => !ids.includes(pane.id)),
      })),
    });
    return left === null ? [] : [left];
  });
}

function withSplit(splits: ReadonlyArray<Split>, old: Split, next: Split): Array<Split> {
  return splits.map((split) => (split === old ? next : split));
}

/** The split a pair of 0.8.1 or before is now: two sides of one pane each. */
export function fromPair(pair: OldPair): Split {
  return {
    way: pair.way,
    alone: pair.alone,
    sides: [
      { share: pair.share, panes: [{ id: pair.first, share: 1 }] },
      { share: 1 - pair.share, panes: [{ id: pair.second, share: 1 }] },
    ],
  };
}

/** Two sessions as a split, even. The first is on the left, or on top. */
export function pairOf(first: SessionId, second: SessionId, way: SplitWay): Split {
  return fromPair({ first, second, way, share: 0.5, alone: false });
}

/**
 * Choosing a session, in the sidebar, in Jump or with Command 1 to 9. You go
 * to it, and its split comes with it. No split is ever changed by going somewhere.
 */
export function choose(shown: Shown, id: SessionId | null): Shown {
  return { selectedId: id, splits: shown.splits };
}

/**
 * Puts a session in a new pane next to the one you are in, to its right or
 * under it, and takes you there. With one pane this makes the split. Across the
 * way the sides lie, the pane joins your side. Along it, it is a new side after
 * yours. A session that comes from another place leaves it: a session is shown
 * in one place. One that is already in your split moves.
 */
export function openNextTo(shown: Shown, id: SessionId, way: SplitWay): Shown {
  const { selectedId } = shown;
  if (selectedId === null) {
    return { selectedId: id, splits: shown.splits };
  }
  if (id === selectedId) {
    return shown;
  }
  const splits = withoutSessions(shown.splits, [id]);
  const mine = splitOf(splits, selectedId);
  const place = placeOf(mine, selectedId);
  if (mine === null || place === null) {
    return { selectedId: id, splits: [...splits, pairOf(selectedId, id, way)] };
  }
  const pane: SplitPane = { id, share: 1 };
  const sides =
    way === mine.way
      ? withRoomFor(mine.sides, place.side + 1, { share: 1, panes: [pane] })
      : mine.sides.map((side, index) =>
          index === place.side
            ? { ...side, panes: withRoomFor(side.panes, place.pane + 1, pane) }
            : side,
        );
  return { selectedId: id, splits: withSplit(splits, mine, { ...mine, sides, alone: false }) };
}

/**
 * Puts a session in the pane you are in, in place of the one that is there,
 * which goes on without a split. With one pane, or for a session that is
 * already in your split, it is the same as going there.
 */
export function putHere(shown: Shown, id: SessionId): Shown {
  const { selectedId } = shown;
  if (selectedId === null || placeOf(shownSplit(shown), id) !== null) {
    return choose(shown, id);
  }
  const splits = withoutSessions(shown.splits, [id]);
  const mine = splitOf(splits, selectedId);
  if (mine === null) {
    return choose(shown, id);
  }
  const sides = mine.sides.map((side) => ({
    ...side,
    panes: side.panes.map((pane) => (pane.id === selectedId ? { ...pane, id } : pane)),
  }));
  return { selectedId: id, splits: withSplit(splits, mine, { ...mine, sides }) };
}

/** Changes the split on screen. With one pane there is nothing to change. */
function changeShown(shown: Shown, change: (split: Split) => Split): Shown {
  const split = shownSplit(shown);
  return split === null
    ? shown
    : { ...shown, splits: withSplit(shown.splits, split, change(split)) };
}

/** Shows only the pane you are in, or all of them again. The split is kept either way. */
export function toggleAlone(shown: Shown): Shown {
  return changeShown(shown, (split) => ({ ...split, alone: !split.alone }));
}

/**
 * Gives the things on one line of the split on screen new shares: its sides
 * (`side` null), or the panes of one side. As many shares as there are things,
 * or nothing changes.
 */
export function withShares(
  shown: Shown,
  side: number | null,
  shares: ReadonlyArray<number>,
): Shown {
  return changeShown(shown, (split) => {
    if (side === null) {
      return shares.length === split.sides.length
        ? { ...split, sides: split.sides.map((each, at) => ({ ...each, share: shares[at] ?? 0 })) }
        : split;
    }
    return {
      ...split,
      sides: split.sides.map((each, at) =>
        at === side && shares.length === each.panes.length
          ? { ...each, panes: each.panes.map((pane, to) => ({ ...pane, share: shares[to] ?? 0 })) }
          : each,
      ),
    };
  });
}

/**
 * Takes a session out of its split. It goes on alone, the others stay
 * together, and you stay where you are. A split of one is no split.
 */
export function takenOut(shown: Shown, id: SessionId): Shown {
  return { ...shown, splits: withoutSessions(shown.splits, [id]) };
}

/** The pane of a side that faces a pane of the side next to it: the one you were in last, or the one level with it. */
function paneFacing(
  to: SplitSide,
  from: SplitSide,
  pane: number,
  seenAt: Readonly<Record<SessionId, number>>,
): SessionId | undefined {
  const [lately] = to.panes
    .filter((each) => (seenAt[each.id] ?? 0) > 0)
    .sort((a, b) => (seenAt[b.id] ?? 0) - (seenAt[a.id] ?? 0));
  if (lately !== undefined) {
    return lately.id;
  }
  const before = from.panes.slice(0, pane).reduce((sum, each) => sum + each.share, 0);
  const middle = before + (from.panes[pane]?.share ?? 0) / 2;
  let end = 0;
  for (const each of to.panes) {
    end += each.share;
    if (middle < end) {
      return each.id;
    }
  }
  return to.panes.at(-1)?.id;
}

/**
 * Moves you to the pane that lies that way in the split on screen. Between
 * sides you land in the pane you were last in there. Where the split's panes
 * all lie in one line, either pair of arrows moves along it. With one pane, or
 * with nothing that way, nothing changes.
 */
export function goToward(
  shown: Shown,
  to: Toward,
  seenAt: Readonly<Record<SessionId, number>> = {},
): Shown {
  const split = shownSplit(shown);
  const place = placeOf(split, shown.selectedId);
  if (split === null || place === null) {
    return shown;
  }
  const step = to === 'left' || to === 'up' ? -1 : 1;
  const alongSides = (to === 'left' || to === 'right') === (split.way === 'beside');
  const inLine = split.sides.every((side) => side.panes.length === 1);
  const from = split.sides[place.side];
  const next = split.sides[place.side + step];
  let target: SessionId | undefined;
  if (alongSides || inLine) {
    target = from && next ? paneFacing(next, from, place.pane, seenAt) : undefined;
  } else {
    target = from?.panes[place.pane + step]?.id;
  }
  return target === undefined ? shown : { ...shown, selectedId: target };
}

/** The session in the pane after the one you are in, and round to the first. Null with one pane. */
export function nextSession(shown: Shown): SessionId | null {
  const split = shownSplit(shown);
  if (split === null || shown.selectedId === null) {
    return null;
  }
  const all = sessionsOf(split);
  return all[(all.indexOf(shown.selectedId) + 1) % all.length] ?? null;
}

/**
 * What is left when sessions have ended. They leave their splits, and the
 * others stay together. If the session you were in is one that ended, you are
 * in the pane before it, or the one after. With no such session `selectedId`
 * is null: where to go next is the caller's to say.
 */
export function withoutEnded(shown: Shown, alive: ReadonlySet<SessionId>): Shown {
  const { selectedId, splits } = shown;
  const gone = splits.flatMap(sessionsOf).filter((id) => !alive.has(id));
  const kept = gone.length === 0 ? splits : withoutSessions(splits, gone);
  if (selectedId !== null && alive.has(selectedId)) {
    return { selectedId, splits: kept };
  }
  const was = selectedId === null ? [] : membersOf(splits, selectedId);
  const at = selectedId === null ? -1 : was.indexOf(selectedId);
  const near = [...was.slice(0, Math.max(at, 0)).toReversed(), ...was.slice(at + 1)].find((id) =>
    alive.has(id),
  );
  return { selectedId: near ?? null, splits: kept };
}

/**
 * The splits whose sessions are all in the same section of the sidebar: the
 * same group, or all in none. A split lives in one place, so that its rows can
 * always be drawn as one unit. One whose sessions have come apart ends.
 * `sectionOf` says where a session is, or undefined for a session that is gone.
 */
export function inOneSection(
  splits: ReadonlyArray<Split>,
  sectionOf: (id: SessionId) => string | null | undefined,
): ReadonlyArray<Split> {
  const kept = splits.filter((split) => {
    const [first, ...rest] = sessionsOf(split).map(sectionOf);
    return first !== undefined && rest.every((section) => section === first);
  });
  return kept.length === splits.length ? splits : kept;
}

function fromZeroToOne(share: number): number {
  return Math.min(Math.max(share, 0), 1);
}

/**
 * The splits read back after a restart, checked against the sessions that came
 * back. A split keeps those of its sessions that did, if there are two or more,
 * and a session stays in the first split that names it.
 */
export function restoredSplits(
  splits: ReadonlyArray<Split>,
  alive: ReadonlySet<SessionId>,
): Array<Split> {
  const taken = new Set<SessionId>();
  const kept: Array<Split> = [];
  for (const split of splits) {
    const sides: Array<SplitSide> = [];
    for (const side of split.sides) {
      const panes: Array<SplitPane> = [];
      for (const pane of side.panes) {
        if (alive.has(pane.id) && !taken.has(pane.id)) {
          taken.add(pane.id);
          panes.push({ id: pane.id, share: fromZeroToOne(pane.share) });
        }
      }
      sides.push({ share: fromZeroToOne(side.share), panes });
    }
    const whole = inOrder({ ...split, sides });
    if (whole !== null) {
      kept.push(whole);
    }
  }
  return kept;
}

/**
 * One section of the sidebar as the units it is listed in: a session on its
 * own, or a split as rows that are drawn joined. A split is listed where the
 * first of its sessions comes, in pane order. One whose sessions are not all
 * in this section cannot be joined: each stays where it is, a unit of one.
 */
export function listedUnits(
  ids: ReadonlyArray<SessionId>,
  splits: ReadonlyArray<Split>,
): Array<Array<SessionId>> {
  const here = new Set(ids);
  const placed = new Set<SessionId>();
  const units: Array<Array<SessionId>> = [];
  for (const id of ids) {
    if (placed.has(id)) {
      continue;
    }
    const all = membersOf(splits, id);
    const unit = all.every((each) => here.has(each)) ? all : [id];
    for (const each of unit) {
      placed.add(each);
    }
    units.push(unit);
  }
  return units;
}

/** The room a pane of this many columns and rows takes, in points: its width beside others, its height below them. */
function roomFor(size: { cols: number; rows: number }, way: SplitWay, cell: CellSize): number {
  return way === 'beside'
    ? Math.ceil(size.cols * cell.width) + PANE_EDGES.across
    : Math.ceil(size.rows * cell.height) + PANE_EDGES.down + PANE_EDGES.bar;
}

/** The room each pane must have to be shown with the others, in points: 80 columns across, or 5 rows down. */
export function paneFloor(way: SplitWay, cell: CellSize): number {
  return roomFor(PANE_FLOOR, way, cell);
}

/** The least room a line can leave a pane, in points: 50 columns across, or 5 rows down. */
export function paneLeast(way: SplitWay, cell: CellSize): number {
  return roomFor(PANE_LEAST, way, cell);
}

/** True when the room has this much for each of them, and the lines between them. */
function holds(room: number, count: number, each: number): boolean {
  return room >= count * each + (count - 1) * SPLIT_LINE;
}

/**
 * True when the room cannot show every pane of a split with the others: the
 * split shows one pane at a time. Each side needs its room along the way the
 * sides lie, and the panes of a side theirs across it.
 */
export function folds(split: Split, room: Room, cell: CellSize): boolean {
  const beside = split.way === 'beside';
  const along = beside ? room.width : room.height;
  const over = beside ? room.height : room.width;
  if (!holds(along, split.sides.length, paneFloor(split.way, cell))) {
    return true;
  }
  const each = paneFloor(across(split.way), cell);
  return split.sides.some((side) => side.panes.length > 1 && !holds(over, side.panes.length, each));
}

/**
 * True when a session can be opened next to the one you are in. It cannot
 * where the split on screen has room for all its panes now and would have to
 * fold with one more. The first split of a session is always made: in a small
 * window it folds, as it always has.
 */
export function hasRoomNextTo(
  shown: Shown,
  id: SessionId,
  way: SplitWay,
  room: Room,
  cell: CellSize,
): boolean {
  const now = shownSplit(shown);
  if (now === null || folds(now, room, cell)) {
    return true;
  }
  const then = shownSplit(openNextTo(shown, id, way));
  return then === null || !folds(then, room, cell);
}

/**
 * The shares of the things on one line, moved as little as it takes to leave
 * each its least. Even when the room has not got that much for all of them.
 */
export function fitShares(
  shares: ReadonlyArray<number>,
  room: number,
  least: number,
): Array<number> {
  const count = shares.length;
  const all = room - (count - 1) * SPLIT_LINE;
  if (all <= 0 || !holds(room, count, least)) {
    return evenShares(count);
  }
  const edge = least / all;
  let fitted = asShares(shares);
  const held = new Set<number>();
  // Those under their least get it, and the rest share what is left as they shared before.
  while (fitted.some((share, at) => !held.has(at) && share < edge)) {
    for (const [at, share] of fitted.entries()) {
      if (share < edge) {
        held.add(at);
      }
    }
    const free = 1 - held.size * edge;
    const rest = fitted.reduce((sum, share, at) => (held.has(at) ? sum : sum + share), 0);
    fitted = fitted.map((share, at) =>
      held.has(at) ? edge : rest > 0 ? (share / rest) * free : free / (count - held.size),
    );
  }
  return fitted;
}

/** Where the line after one of the things on a line is, in points from the room's start. */
export function lineAt(shares: ReadonlyArray<number>, index: number, room: number): number {
  const all = room - (shares.length - 1) * SPLIT_LINE;
  const before = shares.slice(0, index + 1).reduce((sum, share) => sum + share, 0);
  return before * all + index * SPLIT_LINE;
}

/**
 * The shares after the line behind thing `index` is put at a place in the
 * room, counted in points from the room's start. Only the two things it lies
 * between change, and neither goes under its least.
 */
export function movedLine(
  shares: ReadonlyArray<number>,
  index: number,
  point: number,
  room: number,
  least: number,
): Array<number> {
  const fitted = fitShares(shares, room, least);
  const all = room - (shares.length - 1) * SPLIT_LINE;
  const mine = fitted[index];
  const next = fitted[index + 1];
  if (all <= 0 || mine === undefined || next === undefined) {
    return fitted;
  }
  const both = (mine + next) * all;
  if (both < 2 * least) {
    return fitted;
  }
  const start = lineAt(fitted, index, room) - mine * all;
  const size = Math.min(Math.max(point - start, least), both - least);
  return fitted.map((share, at) =>
    at === index ? size / all : at === index + 1 ? (both - size) / all : share,
  );
}

/** The sizes of the things on a line in whole points, for all but the last, which has what is left. */
export function wholeSizes(shares: ReadonlyArray<number>, room: number): Array<number> {
  const all = room - (shares.length - 1) * SPLIT_LINE;
  return shares.slice(0, -1).map((share) => Math.round(share * all));
}
