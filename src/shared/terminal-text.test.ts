import { describe, expect, it } from 'vitest';
import { findInTerminal, matchedLine, terminalText } from './terminal-text.ts';

const server = terminalText([
  '~ % npm start',
  '',
  '  Local:   http://localhost:4747/',
  '  Network: http://localhost:4747/',
  'Ready',
]);

/** The line as a row shows it, with the match in brackets. */
function shown(lines: Array<string>, typed: string): string | null {
  const found = findInTerminal(terminalText(lines), typed);
  if (!found) {
    return null;
  }
  const { text, marks } = matchedLine(found);
  const [[start, end] = [0, 0]] = marks;
  return `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`;
}

describe('finding what a terminal says', () => {
  it('finds the newest place, whatever the capitals', () => {
    expect(findInTerminal(server, 'LOCALHOST:4747')).toEqual({
      line: 3,
      start: 18,
      length: 14,
      text: '  Network: http://localhost:4747/',
    });
    expect(findInTerminal(server, ' npm ')?.line).toBe(0);
    expect(findInTerminal(server, 'ready')).toMatchObject({ line: 4, start: 0, text: 'Ready' });
    expect(findInTerminal(terminalText(['~ % ls']), '~ % ls')).toMatchObject({ line: 0, start: 0 });
  });

  it('looks for the text as it was typed, from three letters on', () => {
    expect(findInTerminal(server, '47')).toBeNull();
    expect(findInTerminal(server, '474')).not.toBeNull();
    // The start of words is for names.
    expect(findInTerminal(server, 'nst')).toBeNull();
    // A match does not run from one line into the next.
    expect(findInTerminal(terminalText(['one', 'two']), 'one two')).toBeNull();
    expect(findInTerminal(terminalText([]), 'anything')).toBeNull();
  });

  it('keeps its place next to a letter whose small form is longer', () => {
    expect(findInTerminal(terminalText(['İİİ port 4747']), 'port')).toMatchObject({ start: 4 });
  });

  it('shows the line with the match marked, without its indent', () => {
    expect(shown(['      Port 4747 is in use'], '4747')).toBe('Port [4747] is in use');
  });

  it('cuts a long line in front of the match, so it can be seen', () => {
    expect(shown([`${'x'.repeat(80)} curl -s localhost:4747/api`], '4747')).toBe(
      '…curl -s localhost:[4747]/api',
    );
    expect(shown([`4747 ${'x'.repeat(5000)}`], '4747')?.length).toBeLessThan(250);
  });
});
