import { Terminal } from '@xterm/xterm';
import { describe, expect, it } from 'vitest';
import { markTopLine, scrollToMark } from './top-line.ts';

/** A terminal of 80 by 24 that has printed 150 numbered lines of 76 characters. */
async function printed(): Promise<Terminal> {
  const terminal = new Terminal({ cols: 80, rows: 24, scrollback: 1000 });
  for (let line = 0; line < 150; line++) {
    await new Promise<void>((done) => {
      terminal.write(`${String(line).padStart(3, '0')} ${'x'.repeat(72)}\r\n`, done);
    });
  }
  return terminal;
}

function topLine(terminal: Terminal): string {
  const buffer = terminal.buffer.active;
  return buffer.getLine(buffer.viewportY)?.translateToString(true).slice(0, 3) ?? '';
}

describe('keeping the line at the top through a new font size', () => {
  it('keeps the line you scrolled back to at the top when the lines wrap again', async () => {
    const terminal = await printed();
    terminal.scrollToLine(50);
    const mark = markTopLine(terminal);
    expect(mark).not.toBeNull();
    // What fitting a pane does after the font has grown.
    terminal.resize(65, 20);
    if (mark) {
      scrollToMark(terminal, mark);
    }
    expect(topLine(terminal)).toBe('050');
    expect(mark?.isDisposed).toBe(true);
  });

  it('marks the first row of a line whose second row is at the top', async () => {
    const terminal = await printed();
    terminal.resize(65, 20);
    // At 65 columns each line takes two rows. Show the second row of line 050 at the top.
    terminal.scrollToLine(101);
    expect(terminal.buffer.active.getLine(101)?.isWrapped).toBe(true);
    const mark = markTopLine(terminal);
    terminal.resize(80, 24);
    if (mark) {
      scrollToMark(terminal, mark);
    }
    expect(topLine(terminal)).toBe('050');
  });

  it.each([
    ['has been reset', '\u001Bc'],
    ['shows a full-screen program', '\u001B[?1049h'],
  ])('leaves a terminal alone that %s since', async (_what, sequence) => {
    const terminal = await printed();
    terminal.scrollToLine(50);
    const mark = markTopLine(terminal);
    await new Promise<void>((done) => {
      terminal.write(sequence, done);
    });
    for (let line = 0; line < 60; line++) {
      await new Promise<void>((done) => {
        terminal.write(`new ${line}\r\n`, done);
      });
    }
    const before = terminal.buffer.active.viewportY;
    if (mark) {
      scrollToMark(terminal, mark);
    }
    expect(terminal.buffer.active.viewportY).toBe(before);
  });

  it('leaves a terminal that follows the bottom at the bottom', async () => {
    const terminal = await printed();
    expect(markTopLine(terminal)).toBeNull();
    terminal.resize(65, 20);
    const buffer = terminal.buffer.active;
    expect(buffer.viewportY).toBe(buffer.baseY);
  });
});
