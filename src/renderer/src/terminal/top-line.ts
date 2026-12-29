// Keeping your place in a terminal you have scrolled back in, when a new font
// size lays its lines out again for another number of columns.

import type { IMarker, Terminal } from '@xterm/xterm';

/**
 * Marks the line at the top of a terminal scrolled back, or gives null for one
 * that follows the bottom, which stays there by itself. A mark moves with its
 * line when the lines are laid out again, but one on a row that carries on from
 * the row above can be dropped then, so it goes on the line's first row.
 */
export function markTopLine(terminal: Terminal): IMarker | null {
  const buffer = terminal.buffer.active;
  if (buffer.viewportY >= buffer.baseY) {
    return null;
  }
  let row = buffer.viewportY;
  while (row > 0 && buffer.getLine(row)?.isWrapped === true) {
    row -= 1;
  }
  const mark = terminal.registerMarker(row - buffer.baseY - buffer.cursorY);
  // Reset, or behind a full-screen program, the terminal no longer shows that line.
  const heard = terminal.buffer.onBufferChange(() => mark.dispose());
  mark.onDispose(() => heard.dispose());
  return mark;
}

/** Scrolls a marked line back to the top, if it is still there, and lets the mark go. */
export function scrollToMark(terminal: Terminal, mark: IMarker): void {
  if (!mark.isDisposed && mark.line >= 0) {
    // xterm scrolls by the distance from where its scroll bar is, which can be off
    // after a new line height. The first call puts the bar right, the second the line.
    terminal.scrollToLine(mark.line);
    terminal.scrollToLine(mark.line);
  }
  mark.dispose();
}
