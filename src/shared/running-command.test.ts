import { describe, expect, it } from 'vitest';
import { commandName, fitToType, programOf, shellWord, shortCommand } from './running-command.ts';
import type { ForegroundProgram } from './running-command.ts';

/** A program as it is offered at a prompt again. */
const typedCommand = (
  program: ForegroundProgram,
  isFile: (path: string) => boolean,
): string | null => fitToType(shortCommand(program, isFile));

const FNM = '/Users/me/Library/Application Support/fnm/node-versions/v24/installation';
const files = new Set([
  `${FNM}/bin/pnpm`,
  `${FNM}/lib/node_modules/pnpm/bin/pnpm.cjs`,
  '/Users/me/My Scripts/sync.py',
  './deploy.sh',
  'server.js',
]);
const isFile = (path: string): boolean => files.has(path);

describe('the name of a program', () => {
  it('is its file without the folders', () => {
    expect(programOf({ executable: '/usr/bin/ssh', commandLine: '/usr/bin/ssh host' })).toBe('ssh');
    expect(programOf({ executable: 'claude', commandLine: 'claude --resume abc' })).toBe('claude');
  });

  it('is one program even with a space in its path', () => {
    const executable = `${FNM}/lib/node_modules/@openai/codex/bin/codex`;
    expect(programOf({ executable, commandLine: `${executable} resume` })).toBe('codex');
  });

  it('has no leading dash for a login shell', () => {
    expect(programOf({ executable: '-zsh', commandLine: '-zsh' })).toBe('zsh');
  });

  it('falls back to the first word when the two do not agree', () => {
    expect(programOf({ executable: '', commandLine: 'npm run dev' })).toBe('npm');
    expect(programOf({ executable: '/bin/bash', commandLine: 'claude /tmp/fake.sh' })).toBe(
      'claude',
    );
  });
});

/** The name a program goes by, given how it was started and the rest of its command line. */
const run = (executable: string, rest: string): string =>
  commandName({ executable, commandLine: `${executable} ${rest}`.trim() });

describe('the name a program goes by', () => {
  it('is its own name when it is not running a script', () => {
    expect(run('claude', '--resume abc')).toBe('claude');
    expect(run('/usr/bin/ssh', 'host')).toBe('ssh');
    expect(run('-zsh', '')).toBe('zsh');
  });

  it('is the script, when node or python runs a command of its own', () => {
    expect(run('node', '/opt/homebrew/bin/gemini --yolo')).toBe('gemini');
    expect(
      run(
        '/Users/me/.pyenv/versions/3.12/bin/python3.12',
        '/Users/me/.pyenv/versions/3.12/bin/aider',
      ),
    ).toBe('aider');
    expect(run('node', '--no-warnings /opt/homebrew/bin/gemini')).toBe('gemini');
  });

  it('finds the script under a folder with a space in its name', () => {
    expect(run(`${FNM}/bin/node`, `${FNM}/bin/gemini -p hello`)).toBe('gemini');
    expect(run('node', `${FNM}/lib/node_modules/pnpm/bin/pnpm.cjs dev`)).toBe('pnpm');
  });

  it('stays the interpreter for a script of your own, whatever its arguments', () => {
    expect(run('node', 'server.js')).toBe('node');
    expect(run('node', '/Users/me/app/server.js /usr/bin/env')).toBe('node');
    expect(run('python3', '-c print(1)')).toBe('python3');
    expect(run('node', '')).toBe('node');
  });
});

describe('a command as it would be typed', () => {
  it('names a program by its name, not its path', () => {
    expect(
      typedCommand({ executable: '/usr/bin/ssh', commandLine: '/usr/bin/ssh me@host' }, isFile),
    ).toBe('ssh me@host');
    expect(typedCommand({ executable: 'vim', commandLine: 'vim src/App.tsx' }, isFile)).toBe(
      'vim src/App.tsx',
    );
  });

  it('keeps the line of a program that renamed itself', () => {
    expect(typedCommand({ executable: 'node', commandLine: 'npm run dev' }, isFile)).toBe(
      'npm run dev',
    );
  });

  it('names a command that node runs from a bin folder by its own name', () => {
    expect(
      typedCommand({ executable: 'node', commandLine: `node ${FNM}/bin/pnpm dev` }, isFile),
    ).toBe('pnpm dev');
    expect(
      typedCommand(
        {
          executable: 'node',
          commandLine: `node ${FNM}/lib/node_modules/pnpm/bin/pnpm.cjs run build --watch`,
        },
        isFile,
      ),
    ).toBe('pnpm run build --watch');
  });

  it('keeps the interpreter for a script of your own, and quotes a path that needs it', () => {
    expect(
      typedCommand(
        {
          executable: '/usr/bin/python3',
          commandLine: '/usr/bin/python3 /Users/me/My Scripts/sync.py --all',
        },
        isFile,
      ),
    ).toBe("python3 '/Users/me/My Scripts/sync.py' --all");
    expect(
      typedCommand(
        { executable: '/bin/bash', commandLine: '/bin/bash ./deploy.sh staging' },
        isFile,
      ),
    ).toBe('bash ./deploy.sh staging');
    expect(typedCommand({ executable: 'node', commandLine: 'node server.js' }, isFile)).toBe(
      'node server.js',
    );
  });

  it('leaves an interpreter given an option, or a file that is not there, as it is', () => {
    expect(
      typedCommand({ executable: 'node', commandLine: 'node -e setTimeout(()=>{},9)' }, isFile),
    ).toBe('node -e setTimeout(()=>{},9)');
    expect(typedCommand({ executable: 'node', commandLine: 'node gone.js' }, isFile)).toBe(
      'node gone.js',
    );
  });

  it('is nothing when it could not be typed safely', () => {
    expect(
      typedCommand({ executable: 'sh', commandLine: 'sh -c echo\nrm -rf ~' }, isFile),
    ).toBeNull();
    expect(
      typedCommand({ executable: 'x', commandLine: `x ${'a'.repeat(500)}` }, isFile),
    ).toBeNull();
  });
});

describe('text that may be typed at a prompt', () => {
  it('is one line of printable characters', () => {
    expect(fitToType('  pnpm dev ')).toBe('pnpm dev');
    expect(fitToType('git log --grep=ąę')).toBe('git log --grep=ąę');
    expect(fitToType('echo hi\r')).toBe('echo hi');
  });

  it('is never something that would run or complete by itself', () => {
    expect(fitToType('echo hi\rrm -rf ~')).toBeNull();
    expect(fitToType('ls\t')).toBe('ls');
    expect(fitToType('ls\tx')).toBeNull();
    expect(fitToType('\u001B[2Jls')).toBeNull();
    expect(fitToType('')).toBeNull();
  });
});

describe('a word for the shell', () => {
  it('is quoted only when it has to be', () => {
    expect(shellWord('/usr/local/bin/codex')).toBe('/usr/local/bin/codex');
    expect(shellWord("/tmp/it's here/codex")).toBe(String.raw`'/tmp/it'\''s here/codex'`);
  });
});
