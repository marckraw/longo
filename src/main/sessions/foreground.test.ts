import { describe, expect, it } from 'vitest';
import {
  foregroundOf,
  foregroundProcessOf,
  parseExecutables,
  parseProcessTable,
  parseStartTimes,
  parseWorkingFolders,
  programName,
  settledForeground,
} from './foreground.ts';

const table = parseProcessTable(
  [
    '39127 54734 -zsh',
    '54734 54734 claude --resume 3334ed1a',
    '  700   700 /bin/zsh -l',
    '  900   901 -zsh',
    '  901   901 npm run dev',
    'garbage line',
  ].join('\n'),
);

describe('foregroundOf', () => {
  it('names the program the shell is running by how it was started', () => {
    expect(foregroundOf(39_127, table)).toBe('claude');
    expect(foregroundOf(900, table)).toBe('npm');
  });

  it('names the shell itself when nothing else is in the foreground', () => {
    expect(foregroundOf(700, table)).toBe('zsh');
  });

  it('gives null for a shell that has gone', () => {
    expect(foregroundOf(1, table)).toBeNull();
  });
});

describe('programName', () => {
  it("drops the folder and a login shell's dash", () => {
    expect(programName('-zsh')).toBe('zsh');
    expect(programName('/opt/homebrew/bin/node server.js')).toBe('node');
  });
});

describe('parseWorkingFolders', () => {
  it('pairs each process with its folder', () => {
    const folders = parseWorkingFolders(
      'p700\nfcwd\nn/Users/me/Downloads\np900\nfcwd\nn/Users/me/Projects/app\n',
    );
    expect(folders.get(700)).toBe('/Users/me/Downloads');
    expect(folders.get(900)).toBe('/Users/me/Projects/app');
  });
});

describe('settledForeground', () => {
  it('ignores a program seen only once', () => {
    expect(settledForeground('zsh', 'zsh', 'bash', 'zsh')).toBe('zsh');
  });

  it('shows a program seen twice in a row', () => {
    expect(settledForeground('zsh', 'claude', 'claude', 'zsh')).toBe('claude');
  });

  it('goes back to the shell at once', () => {
    expect(settledForeground('claude', 'claude', 'zsh', 'zsh')).toBe('zsh');
  });
});

describe('a program whose path has a space in it', () => {
  const codex =
    '/Users/me/Library/Application Support/fnm/lib/node_modules/@openai/codex/bin/codex';
  const executables = parseExecutables(
    [`  500 -zsh`, `  501 ${codex}`, '  502 /bin/zsh', 'garbage'].join('\n'),
  );
  const spaced = parseProcessTable(
    ['  500   501 -zsh', `  501   501 ${codex} resume`, '  502   502 /bin/zsh -l'].join('\n'),
    executables,
  );

  it('is named by its file, not by the first word of its path', () => {
    expect(foregroundOf(500, spaced)).toBe('codex');
    expect(foregroundProcessOf(500, spaced)).toEqual({
      pid: 501,
      name: 'codex',
      executable: codex,
      commandLine: `${codex} resume`,
    });
  });

  it('still names a shell by its name', () => {
    expect(foregroundOf(502, spaced)).toBe('zsh');
  });
});

describe('when processes started', () => {
  it('reads the time ps gives, on this clock', () => {
    const times = parseStartTimes(
      ['86472 Mon Dec 14 13:19:36 2026', '  501 Fri Dec  4 09:05:00 2026', 'nonsense'].join('\n'),
    );
    expect(times.get(86_472)).toBe(new Date(2026, 11, 14, 13, 19, 36).getTime());
    expect(times.get(501)).toBe(new Date(2026, 11, 4, 9, 5, 0).getTime());
    expect(times.size).toBe(2);
  });
});
