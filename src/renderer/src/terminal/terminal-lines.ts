// Reading what a terminal holds line by line, and going to a place in it.

import type { IBuffer, Terminal } from '@xterm/xterm';
import { findInTerminal, terminalText } from '@shared/terminal-text.ts';

interface Lines {
  /** Each line in one piece, however many rows of the screen it takes */
  lines: Array<string>;
  /** The row each of them starts on */
  rows: Array<number>;
}

/** What a row says. One that carries on into the next keeps the spaces at its end: they are part of the line. */
function rowText(buffer: IBuffer, row: number): string {
  const carriesOn = buffer.getLine(row + 1)?.isWrapped === true;
  return buffer.getLine(row)?.translateToString(!carriesOn) ?? '';
}

export function terminalLines(terminal: Terminal): Lines {
  const buffer = terminal.buffer.active;
  const lines: Array<string> = [];
  const rows: Array<number> = [];
  for (let row = 0; row < buffer.length; row++) {
    if (buffer.getLine(row)?.isWrapped === true && lines.length > 0) {
      lines[lines.length - 1] += rowText(buffer, row);
    } else {
      lines.push(rowText(buffer, row));
      rows.push(row);
    }
  }
  return { lines, rows };
}

/**
 * The cell a letter of a line is in, counted from the start of the line's first
 * row. A wide letter takes two cells, and an emoji is several letters in one.
 */
function cellOf(terminal: Terminal, firstRow: number, letter: number): number {
  const buffer = terminal.buffer.active;
  let left = letter;
  let row = firstRow;
  for (;;) {
    const length = rowText(buffer, row).length;
    if (left < length || buffer.getLine(row + 1)?.isWrapped !== true) {
      break;
    }
    left -= length;
    row += 1;
  }
  const line = buffer.getLine(row);
  let column = 0;
  while (left > 0 && line && column < terminal.cols) {
    const cell = line.getCell(column);
    left -= cell?.getChars().length || 1;
    column += cell?.getWidth() || 1;
  }
  return (row - firstRow) * terminal.cols + column;
}

/**
 * Selects the newest place where a terminal says what was typed, and scrolls it
 * to the middle. False when it no longer says it.
 */
export function goToText(terminal: Terminal, typed: string): boolean {
  const { lines, rows } = terminalLines(terminal);
  const found = findInTerminal(terminalText(lines), typed);
  const firstRow = found === null ? undefined : rows[found.line];
  if (found === null || firstRow === undefined) {
    return false;
  }
  const from = cellOf(terminal, firstRow, found.start);
  const to = cellOf(terminal, firstRow, found.start + found.length);
  const row = firstRow + Math.floor(from / terminal.cols);
  terminal.select(from % terminal.cols, row, to - from);
  terminal.scrollToLine(Math.max(row - Math.floor(terminal.rows / 2), 0));
  return true;
}
