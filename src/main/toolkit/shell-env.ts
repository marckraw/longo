// The environment your own terminal has. An app started from the Dock gets a
// bare one, in which no agent would be found and a server that reads its token
// from a variable would look broken. So the login shell is asked once.

import { execFile } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type Env = Record<string, string | undefined>;

const MARK = '__longo_env__';
const SHELL_WAIT_MS = 10_000;

/** Reads what `env -0` printed after the mark. Whatever the setup files printed comes before it. */
export function parseEnvironment(output: string): Env {
  const at = output.lastIndexOf(MARK);
  if (at === -1) {
    return {};
  }
  return Object.fromEntries(
    output
      .slice(at + MARK.length)
      .split('\0')
      .filter((entry) => entry.includes('='))
      .map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]),
  );
}

export async function loginEnvironment(): Promise<Env> {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('ELECTRON_')),
  );
  const shell = process.env['SHELL'] ?? '/bin/zsh';
  const asked = run(shell, ['-ilc', `printf ${MARK}; /usr/bin/env -0`], {
    env: inherited,
    timeout: SHELL_WAIT_MS,
    maxBuffer: 1 << 22,
  });
  // A setup file that reads from the terminal must not wait for an answer nobody will type.
  asked.child.stdin?.end();
  const { stdout } = await asked;
  return { ...inherited, ...parseEnvironment(stdout) };
}

/** The full path of a program, looked up the way a shell would, or null if there is none. */
export function findProgram(name: string, env: Env): string | null {
  for (const folder of (env['PATH'] ?? '').split(delimiter)) {
    if (folder === '') {
      continue;
    }
    const path = join(folder, name);
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      // Not in this one.
    }
  }
  return null;
}
