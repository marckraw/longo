// Finding what you typed in what a terminal says. Pure, so the rules can be
// tested without a window.

import type { Marked } from './jump.ts';

/** What a terminal holds, one line of text per line however it wraps, ready to be searched. */
export interface TerminalText {
  text: string;
  /** The same, in small letters, with every letter in the same place */
  lower: string;
}

export interface TerminalMatch {
  /** The number of the line, counted from the top */
  line: number;
  /** Where in the line it starts */
  start: number;
  length: number;
  /** The whole line */
  text: string;
}

/** The fewest letters that are looked for: one or two are in nearly every terminal. */
export const TERMINAL_LEAST = 3;
/** The most of a line that stays in front of the match when the line is cut. */
const BEFORE = 20;
/** A match that ends within this many letters can be seen without cutting the line. */
const SEEN = 36;
/** The most of a line that is shown. */
const MOST = 200;

function lowered(text: string): string {
  const lower = text.toLocaleLowerCase();
  // Lower-casing a few letters changes their length, and then places would be off.
  return lower.length === text.length ? lower : text;
}

export function terminalText(lines: ReadonlyArray<string>): TerminalText {
  return { text: lines.join('\n'), lower: lines.map(lowered).join('\n') };
}

/** What is looked for in terminals, or null when too little has been typed. */
export function terminalQuery(typed: string): string | null {
  const query = lowered(typed.trim());
  return query.length < TERMINAL_LEAST ? null : query;
}

/** The newest place, the one furthest down, where a terminal says what was typed. */
export function findInTerminal({ text, lower }: TerminalText, typed: string): TerminalMatch | null {
  const query = terminalQuery(typed);
  const at = query === null ? -1 : lower.lastIndexOf(query);
  if (query === null || at === -1) {
    return null;
  }
  const lineStart = at === 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at);
  let line = 0;
  for (
    let next = text.indexOf('\n');
    next !== -1 && next < at;
    next = text.indexOf('\n', next + 1)
  ) {
    line += 1;
  }
  return {
    line,
    start: at - lineStart,
    length: query.length,
    text: text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd),
  };
}

/** The line a match is in, as a row can show it: without its indent, and cut so the match can be seen. */
export function matchedLine({ text, start, length }: TerminalMatch): Marked {
  const indent = text.length - text.trimStart().length;
  let from = indent;
  if (start + length - indent > SEEN) {
    // At the start of a word, if one starts between here and the match.
    const least = Math.max(start - BEFORE, indent);
    const space = text.slice(least, start).indexOf(' ');
    from = space === -1 ? least : least + space + 1;
  }
  const front = from > indent ? '…' : '';
  const markStart = start - from + front.length;
  return {
    text: `${front}${text.slice(from, from + MOST).trimEnd()}`,
    marks: [[markStart, markStart + length]],
  };
}
