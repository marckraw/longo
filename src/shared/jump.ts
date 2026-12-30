// Jump to a session: which sessions a few typed letters find, in what order,
// and which letters to mark. Pure, so the rules can be tested without a window.

import { findInTerminal, matchedLine } from './terminal-text.ts';
import type { TerminalText } from './terminal-text.ts';
import type { SessionId } from './types.ts';

/** Stretches of a text to mark, each from `start` up to but not including `end`. */
export type Marks = Array<[start: number, end: number]>;

export interface Marked {
  text: string;
  marks: Marks;
}

export interface JumpSession {
  id: SessionId;
  name: string;
  /** What its row in the sidebar says it is doing */
  doing: string;
  /** Its group's name, or null */
  group: string | null;
  /** Its current folder, written the short way (~/Projects) */
  folder: string;
  /** The program in its foreground */
  program: string;
  needsYou: boolean;
  /** When you were last in it, in ms */
  seenAt: number;
  /** True for the session you are in */
  current: boolean;
}

export interface JumpRow {
  id: SessionId;
  name: Marked;
  /** The line beside the name: what the session is doing, unless a match put something else there */
  detail: Marked;
  /** What `detail` holds */
  shows: 'doing' | 'folder' | 'program' | 'said';
  group: Marked | null;
  current: boolean;
}

export interface JumpSection {
  heading: 'Needs you' | 'Recent' | 'In the terminal' | null;
  rows: Array<JumpRow>;
}

interface Match {
  marks: Marks;
  /** How good the match is: 4 the start of the text, 3 the start of a word, 2 the starts of several words, 1 inside a word */
  rank: number;
}

interface Word {
  start: number;
  end: number;
}

function wordsOf(text: string): Array<Word> {
  return Array.from(text.matchAll(/[\p{L}\p{N}]+/gu), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** The query as one run of letters somewhere in the text, at the start of a word if it can be. */
function asOnePiece(lower: string, query: string, words: Array<Word>): Match | null {
  const first = lower.indexOf(query);
  if (first === -1) {
    return null;
  }
  if (first === 0) {
    return { marks: [[0, query.length]], rank: 4 };
  }
  const atWord = words.find((word) => lower.startsWith(query, word.start));
  const start = atWord?.start ?? first;
  return { marks: [[start, start + query.length]], rank: atWord ? 3 : 1 };
}

/** The query as the starts of words, in order: "fps" for Fix preset sync, "fipre" too. */
function asWordStarts(lower: string, letters: string, words: Array<Word>): Marks | null {
  const from = (wordIndex: number, used: number): Marks | null => {
    if (used === letters.length) {
      return [];
    }
    for (let index = wordIndex; index < words.length; index++) {
      const word = words[index];
      if (!word) {
        continue;
      }
      const most = Math.min(word.end - word.start, letters.length - used);
      // The longest start of this word first, then shorter ones, so "fipre" is not stuck on "f".
      for (let length = most; length >= 1; length--) {
        if (!lower.startsWith(letters.slice(used, used + length), word.start)) {
          continue;
        }
        const rest = from(index + 1, used + length);
        if (rest) {
          return [[word.start, word.start + length], ...rest];
        }
      }
    }
    return null;
  };
  return from(0, 0);
}

/** Where a query matches a text, and how well, or null if it does not. Capitals are ignored. */
export function matchText(text: string, typed: string): Match | null {
  const query = typed.trim().toLocaleLowerCase();
  if (query === '') {
    return null;
  }
  const lower = text.toLocaleLowerCase();
  // Lower-casing a few letters changes their length, and then places would be off.
  if (lower.length !== text.length) {
    return null;
  }
  const words = wordsOf(lower);
  const piece = asOnePiece(lower, query, words);
  if (piece && piece.rank >= 3) {
    return piece;
  }
  const starts = asWordStarts(lower, query.replaceAll(/\s+/g, ''), words);
  if (starts && starts.length > 1) {
    return { marks: starts, rank: 2 };
  }
  return piece;
}

const unmarked = (text: string): Marked => ({ text, marks: [] });
const shifted = (marks: Marks, by: number): Marks =>
  marks.map(([start, end]) => [start + by, end + by]);

/** Most recently seen first. */
function byRecency(a: JumpSession, b: JumpSession): number {
  return b.seenAt - a.seenAt;
}

function plainRow(session: JumpSession): JumpRow {
  return {
    id: session.id,
    name: unmarked(session.name),
    detail: unmarked(session.doing),
    shows: 'doing',
    group: session.group === null ? null : unmarked(session.group),
    current: session.current,
  };
}

const RUNNING = 'Running ';

/** The row for a session the query found, with its score, or null if it found nothing in it. */
function matchedRow(session: JumpSession, query: string): { row: JumpRow; score: number } | null {
  const name = matchText(session.name, query);
  const group = session.group === null ? null : matchText(session.group, query);
  const folder = matchText(session.folder, query);
  const program = matchText(session.program, query);
  // A match in the name counts for most, then the group, then the folder or the program.
  const score = Math.max(
    name ? 30 + name.rank : 0,
    group ? 20 + group.rank : 0,
    folder ? 10 + folder.rank : 0,
    program ? 10 + program.rank : 0,
  );
  if (score === 0) {
    return null;
  }

  const row = plainRow(session);
  row.name = { text: session.name, marks: name?.marks ?? [] };
  if (session.group !== null) {
    row.group = { text: session.group, marks: group?.marks ?? [] };
  }
  const folderAt = session.doing.indexOf(session.folder);
  const shown = name !== null || group !== null;
  if (folder && folderAt !== -1) {
    // The row already says where the session is: mark it there.
    row.detail = { text: session.doing, marks: shifted(folder.marks, folderAt) };
  } else if (folder && !shown) {
    row.detail = { text: session.folder, marks: folder.marks };
    row.shows = 'folder';
  } else if (program && !shown && !folder) {
    row.detail = {
      text: `${RUNNING}${session.program}`,
      marks: shifted(program.marks, RUNNING.length),
    };
    row.shows = 'program';
  }
  return { row, score };
}

/**
 * What Jump lists. With nothing typed: every session, those that need you
 * first, then the rest by how recently you were in them, and the one you are
 * in last. With something typed: the sessions it finds, best match first, and
 * under them those found only by what their terminals say, if `texts` has that.
 */
export function jumpList(
  sessions: ReadonlyArray<JumpSession>,
  typed: string,
  texts: ReadonlyMap<SessionId, TerminalText> = new Map(),
): Array<JumpSection> {
  const others = sessions.filter((session) => !session.current).sort(byRecency);
  const here = sessions.filter((session) => session.current);

  if (typed.trim() === '') {
    const waiting = others.filter((session) => session.needsYou);
    const rest = [...others.filter((session) => !session.needsYou), ...here];
    return [
      { heading: 'Needs you' as const, rows: waiting.map(plainRow) },
      { heading: 'Recent' as const, rows: rest.map(plainRow) },
    ].filter((section) => section.rows.length > 0);
  }

  // Among equal matches the order is the one above: needs you, then recent, then where you are.
  const inOrder = [
    ...others.filter((session) => session.needsYou),
    ...others.filter((session) => !session.needsYou),
    ...here,
  ];
  const found = inOrder
    .flatMap((session) => matchedRow(session, typed) ?? [])
    // Sorting keeps the order of equals.
    .sort((a, b) => b.score - a.score);
  const named = new Set(found.map(({ row }) => row.id));
  const said = inOrder.flatMap((session) => {
    const text = named.has(session.id) ? undefined : texts.get(session.id);
    const match = text ? findInTerminal(text, typed) : null;
    return match
      ? [{ ...plainRow(session), detail: matchedLine(match), shows: 'said' as const }]
      : [];
  });
  return [
    { heading: null, rows: found.map(({ row }) => row) },
    { heading: 'In the terminal' as const, rows: said },
  ].filter((section) => section.rows.length > 0);
}
