// The rules of splits. A split is a pair of sessions that are shown together,
// side by side or one above the other. It belongs to the two sessions, not to
// the window: going to either of them shows both, and there can be a pair for
// every project you have open. Nothing here touches the window; it only says
// what is shown after each thing you can do.

import type { SessionId } from './types.ts';

/** Which way the second pane lies: to the right of the first, or under it. */
export type SplitWay = 'beside' | 'below';
/** The first pane is the left one, or the top one. */
export type PaneSide = 'first' | 'second';

/** Two sessions that are shown together. A session is in one pair at most. */
export interface Split {
  first: SessionId;
  second: SessionId;
  way: SplitWay;
  /** How much of the room the first pane has, from 0 to 1 */
  share: number;
  /** True while only the pane you are in is shown. The pair is kept. */
  alone: boolean;
}

/** What is on screen: the session you are in. Its pair, if it has one, is shown with it. */
export interface Shown {
  selectedId: SessionId | null;
  splits: ReadonlyArray<Split>;
}

/** The size of one character of a terminal, in points. */
export interface CellSize {
  width: number;
  height: number;
}

/** Two panes are shown only where each can have this much. With less room the split folds. */
export const PANE_FLOOR = { cols: 80, rows: 10 } as const;
/**
 * How small the line can make one pane, to give the other the rest. Fifty
 * columns leaves the other pane two thirds of the room, or more, wherever two
 * are shown.
 */
export const PANE_LEAST = { cols: 50, rows: 10 } as const;
/** The line between two panes, in points. */
export const SPLIT_LINE = 1;
/** How far an arrow key moves the line. */
export const SHARE_STEP = 0.05;
/** More pairs than this are not kept: far more than there are sessions to pair. */
export const SPLITS_MAX = 200;
const EVEN = 0.5;
/**
 * What a pane has that is not columns or rows, in points: the space around its
 * terminal (24 each side, 36 above and below together), the 14 the terminal
 * keeps free for its scrollbar, and the bar above it.
 */
const PANE_EDGES = { across: 48 + 14, down: 36, bar: 53 } as const;

/** Which pane of a pair a session is in, or null if it is not in that pair. */
export function paneOf(split: Split | null, id: SessionId | null): PaneSide | null {
  if (split === null || id === null) {
    return null;
  }
  if (split.first === id) {
    return 'first';
  }
  return split.second === id ? 'second' : null;
}

/** The pair a session is in, or null if it has none. */
export function splitOf(splits: ReadonlyArray<Split>, id: SessionId | null): Split | null {
  return splits.find((split) => paneOf(split, id) !== null) ?? null;
}

/** The pair on screen: the one the session you are in belongs to. */
export function shownSplit(shown: Shown): Split | null {
  return splitOf(shown.splits, shown.selectedId);
}

/** The session a session is paired with, or null if it has no pair. */
export function partnerOf(splits: ReadonlyArray<Split>, id: SessionId | null): SessionId | null {
  const split = splitOf(splits, id);
  if (split === null) {
    return null;
  }
  return split.first === id ? split.second : split.first;
}

/** The session in the pane you are not in, or null with one pane. */
export function otherSession(shown: Shown): SessionId | null {
  return partnerOf(shown.splits, shown.selectedId);
}

function withSplit(splits: ReadonlyArray<Split>, old: Split, next: Split): Array<Split> {
  return splits.map((split) => (split === old ? next : split));
}

/** The pairs without any that hold one of these sessions. */
function withoutPairsOf(splits: ReadonlyArray<Split>, ids: ReadonlyArray<SessionId>): Array<Split> {
  return splits.filter((split) => !ids.some((id) => paneOf(split, id) !== null));
}

/**
 * Choosing a session, in the sidebar, in Jump or with Command 1 to 9. You go
 * to it, and its pair comes with it. No pair is ever changed by going somewhere.
 */
export function choose(shown: Shown, id: SessionId | null): Shown {
  return { selectedId: id, splits: shown.splits };
}

/**
 * Puts a session in the pane next to the one you are in, and takes you there.
 * With one pane this makes the pair. With two, the session takes the place of
 * the one in the other pane, which goes on without a pair. A session that comes
 * from another pair leaves it: a session is shown in one place.
 */
export function openNextTo(shown: Shown, id: SessionId, way: SplitWay): Shown {
  const { selectedId, splits } = shown;
  if (selectedId === null) {
    return { selectedId: id, splits };
  }
  if (id === selectedId) {
    return shown;
  }
  const mine = splitOf(splits, selectedId);
  if (mine !== null && paneOf(mine, id) !== null) {
    // Already beside you: asking again only turns the pair that way.
    return { selectedId: id, splits: withSplit(splits, mine, { ...mine, way, alone: false }) };
  }
  const first = mine?.first === selectedId || mine === null;
  const pair: Split = {
    first: first ? selectedId : id,
    second: first ? id : selectedId,
    way,
    share: mine?.share ?? EVEN,
    alone: false,
  };
  return { selectedId: id, splits: [...withoutPairsOf(splits, [selectedId, id]), pair] };
}

/**
 * Puts a session in the pane you are in, in place of the one that is there,
 * which goes on without a pair. With one pane it is the same as going there.
 */
export function putHere(shown: Shown, id: SessionId): Shown {
  const { selectedId, splits } = shown;
  const mine = splitOf(splits, selectedId);
  if (mine === null || selectedId === null || paneOf(mine, id) !== null) {
    return choose(shown, id);
  }
  const side = paneOf(mine, selectedId) ?? 'first';
  const pair: Split = { ...mine, [side]: id };
  return { selectedId: id, splits: [...withoutPairsOf(splits, [selectedId, id]), pair] };
}

/** Changes the pair on screen. With one pane there is nothing to change. */
function changeShown(shown: Shown, change: (split: Split) => Split): Shown {
  const split = shownSplit(shown);
  return split === null
    ? shown
    : { ...shown, splits: withSplit(shown.splits, split, change(split)) };
}

/** Shows only the pane you are in, or both again. The pair is kept either way. */
export function toggleAlone(shown: Shown): Shown {
  return changeShown(shown, (split) => ({ ...split, alone: !split.alone }));
}

/** Side by side becomes stacked, and the other way round. The line starts even again. */
export function turned(shown: Shown): Shown {
  return changeShown(shown, (split) => ({
    ...split,
    way: split.way === 'beside' ? 'below' : 'beside',
    share: EVEN,
  }));
}

/** Puts the line between the panes on screen somewhere else. */
export function withShare(shown: Shown, share: number): Shown {
  return changeShown(shown, (split) => ({ ...split, share }));
}

/** Ends the pair a session is in. Both sessions go on, each alone, and you stay where you are. */
export function unpaired(shown: Shown, id: SessionId): Shown {
  return { ...shown, splits: withoutPairsOf(shown.splits, [id]) };
}

/** Moves you to one pane of the pair on screen. With one pane nothing changes. */
export function goToPane(shown: Shown, side: PaneSide): Shown {
  const split = shownSplit(shown);
  return split === null ? shown : { ...shown, selectedId: split[side] };
}

/**
 * What is left when sessions have ended. A pair that loses a session ends. If
 * the session you were in is the one that ended, you are in the one it was
 * paired with. With no such session `selectedId` is null: where to go next is
 * the caller's to say.
 */
export function withoutEnded(shown: Shown, alive: ReadonlySet<SessionId>): Shown {
  const { selectedId, splits } = shown;
  const kept = splits.filter((split) => alive.has(split.first) && alive.has(split.second));
  const pairs = kept.length === splits.length ? splits : kept;
  if (selectedId !== null && alive.has(selectedId)) {
    return { selectedId, splits: pairs };
  }
  const partner = partnerOf(splits, selectedId);
  return { selectedId: partner !== null && alive.has(partner) ? partner : null, splits: pairs };
}

/**
 * The pairs whose two sessions are in the same section of the sidebar: the
 * same group, or both in none. A pair lives in one place, so that its two rows
 * can always be drawn as one unit. One whose sessions have come apart ends.
 * `sectionOf` says where a session is, or undefined for a session that is gone.
 */
export function inOneSection(
  splits: ReadonlyArray<Split>,
  sectionOf: (id: SessionId) => string | null | undefined,
): ReadonlyArray<Split> {
  const kept = splits.filter((split) => {
    const first = sectionOf(split.first);
    return first !== undefined && first === sectionOf(split.second);
  });
  return kept.length === splits.length ? splits : kept;
}

/**
 * The pairs read back after a restart, checked against the sessions that came
 * back. A pair is kept only if both of its sessions did, and a session stays
 * in the first pair that names it.
 */
export function restoredSplits(
  splits: ReadonlyArray<Split>,
  alive: ReadonlySet<SessionId>,
): Array<Split> {
  const taken = new Set<SessionId>();
  const kept: Array<Split> = [];
  for (const split of splits) {
    const whole =
      split.first !== split.second &&
      alive.has(split.first) &&
      alive.has(split.second) &&
      !taken.has(split.first) &&
      !taken.has(split.second);
    if (whole) {
      taken.add(split.first).add(split.second);
      kept.push({ ...split, share: Math.min(Math.max(split.share, 0), 1) });
    }
  }
  return kept;
}

/**
 * One section of the sidebar as the units it is listed in: a session on its
 * own, or a pair as two rows that are drawn joined. A pair is listed where the
 * first of its sessions comes, in pane order, so the upper row is the left or
 * top pane. Two sessions paired across sections cannot be joined: each stays
 * where it is, a unit of one.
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
    const split = splitOf(splits, id);
    const unit =
      split !== null && here.has(split.first) && here.has(split.second)
        ? [split.first, split.second]
        : [id];
    for (const each of unit) {
      placed.add(each);
    }
    units.push(unit);
  }
  return units;
}

/** What a pane is called: by where it is. */
export function paneName(way: SplitWay, side: PaneSide): 'left' | 'right' | 'top' | 'bottom' {
  if (way === 'beside') {
    return side === 'first' ? 'left' : 'right';
  }
  return side === 'first' ? 'top' : 'bottom';
}

/** The room a pane of this many columns and rows takes along the split, in points. */
function roomFor(size: { cols: number; rows: number }, way: SplitWay, cell: CellSize): number {
  return way === 'beside'
    ? Math.ceil(size.cols * cell.width) + PANE_EDGES.across
    : Math.ceil(size.rows * cell.height) + PANE_EDGES.down + PANE_EDGES.bar;
}

/** The room each pane must have for two to be shown, in points: 80 columns across, or 10 rows down. */
export function paneFloor(way: SplitWay, cell: CellSize): number {
  return roomFor(PANE_FLOOR, way, cell);
}

/** The least room the line can leave a pane, in points: 50 columns across, or 10 rows down. */
export function paneLeast(way: SplitWay, cell: CellSize): number {
  return roomFor(PANE_LEAST, way, cell);
}

/** True when the room cannot give both panes this much: the split shows one pane at a time. */
export function folds(room: number, floor: number): boolean {
  return room < 2 * floor + SPLIT_LINE;
}

/**
 * The share the first pane gets, moved as little as it takes to leave both
 * panes their least. Even when the room has not got that much for both.
 */
export function fitShare(share: number, room: number, least: number): number {
  const both = room - SPLIT_LINE;
  if (both <= 0 || folds(room, least)) {
    return EVEN;
  }
  const edge = least / both;
  return Math.min(Math.max(share, edge), 1 - edge);
}

/** The share that puts the line at a place in the room, counted in points from the room's start. */
export function shareAt(point: number, room: number): number {
  const both = room - SPLIT_LINE;
  return both <= 0 ? EVEN : Math.min(Math.max(point / both, 0), 1);
}
