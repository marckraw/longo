import { Terminal } from '@xterm/xterm';
import { describe, expect, it } from 'vitest';
import { goToText, terminalLines } from './terminal-lines.ts';

/** A terminal that has printed this. What is selected in it cannot be asked without a window, so it is noted. */
async function printed(
  text: string,
): Promise<{ terminal: Terminal; selected: Array<Array<number>> }> {
  const terminal = new Terminal({ cols: 20, rows: 10, scrollback: 1000 });
  await new Promise<void>((done) => {
    terminal.write(text, done);
  });
  const selected: Array<Array<number>> = [];
  terminal.select = (...place) => {
    selected.push(place);
  };
  return { terminal, selected };
}

const numbered = (from: number, to: number): string =>
  Array.from({ length: to - from }, (_unused, at) => `line ${from + at}\r\n`).join('');

describe('going to what a terminal says', () => {
  it('reads a line that wraps as one line', async () => {
    const { terminal } = await printed('a line longer than twenty columns\r\nshort');
    expect(terminalLines(terminal).lines.slice(0, 2)).toEqual([
      'a line longer than twenty columns',
      'short',
    ]);
    expect(terminalLines(terminal).rows.slice(0, 2)).toEqual([0, 2]);
  });

  it('selects the newest place and scrolls it to the middle', async () => {
    const { terminal, selected } = await printed(
      `port 4747\r\n${numbered(1, 50)}port 4747\r\n${numbered(51, 100)}`,
    );
    expect(goToText(terminal, '4747')).toBe(true);
    expect(selected).toEqual([[5, 50, 4]]);
    expect(terminal.buffer.active.viewportY).toBe(45);
  });

  it('finds the right cells across a wrap, and after wide letters', async () => {
    const { terminal, selected } = await printed('0123456789abcdefPORT 4747\r\n日本 👍 port 80');
    goToText(terminal, 'port 47');
    goToText(terminal, 'port 80');
    // The first runs over the end of the first row. The second comes after two letters that
    // take two cells each, and an emoji that is two letters in one cell.
    expect(selected).toEqual([
      [16, 0, 7],
      [7, 2, 7],
    ]);
    const cells = Array.from({ length: 7 }, (_unused, at) =>
      terminal.buffer.active
        .getLine(2)
        ?.getCell(7 + at)
        ?.getChars(),
    );
    expect(cells.join('')).toBe('port 80');
  });

  it('leaves a terminal alone that no longer says it', async () => {
    const { terminal, selected } = await printed(numbered(1, 50));
    const before = terminal.buffer.active.viewportY;
    expect(goToText(terminal, 'port 4747')).toBe(false);
    expect(selected).toEqual([]);
    expect(terminal.buffer.active.viewportY).toBe(before);
  });
});
