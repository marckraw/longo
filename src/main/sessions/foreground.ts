// Finds out, for each session, which program is in the foreground and which
// folder its shell is in. Both come from the operating system, because a shell
// does not announce them.

import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import { commandName } from '@shared/running-command.ts';

const run = promisify(execFile);

interface ProcessRow {
  pid: number;
  /** The process group in the foreground of this process's terminal */
  foregroundGroup: number;
  command: string;
  /**
   * How the program was started: its own name or path, in one piece even when
   * it has spaces in it. '' if that is not known.
   */
  executable: string;
}

/** Reads `ps -o pid=,comm=` output: how each process was started, which may have spaces in it. */
export function parseExecutables(output: string): Map<number, string> {
  const executables = new Map<number, string>();
  for (const line of output.split('\n')) {
    const match = /^\s*(?<pid>\d+)\s+(?<executable>.+)$/.exec(line);
    if (match?.groups) {
      executables.set(Number(match.groups['pid']), (match.groups['executable'] ?? '').trimEnd());
    }
  }
  return executables;
}

/** Reads `ps -o pid=,tpgid=,command=` output. `executables` is what parseExecutables read. */
export function parseProcessTable(
  output: string,
  executables: ReadonlyMap<number, string> = new Map(),
): Map<number, ProcessRow> {
  const rows = new Map<number, ProcessRow>();
  for (const line of output.split('\n')) {
    const match = /^\s*(?<pid>\d+)\s+(?<group>-?\d+)\s+(?<command>.+)$/.exec(line);
    const groups = match?.groups;
    if (!groups) {
      continue;
    }
    const pid = Number(groups['pid']);
    rows.set(pid, {
      pid,
      foregroundGroup: Number(groups['group']),
      command: groups['command'] ?? '',
      executable: executables.get(pid) ?? '',
    });
  }
  return rows;
}

/**
 * The name to show for a command line: the program without its folder, and
 * without the leading dash a login shell has ("-zsh").
 */
export function programName(command: string): string {
  const [program = ''] = command.trim().split(/\s+/);
  return basename(program).replace(/^-/, '');
}

/**
 * The program in the foreground of the terminal a shell owns. A program is
 * named by how it was started ("claude"), not by its file on disk, which for
 * some tools is only a version number.
 */
export function foregroundOf(shellPid: number, table: Map<number, ProcessRow>): string | null {
  return foregroundProcessOf(shellPid, table)?.name ?? null;
}

/** The program in the foreground of a session's terminal. */
export interface ForegroundProcess {
  /** Its process id: what an agent's own records are filed under */
  pid: number;
  name: string;
  executable: string;
  commandLine: string;
}

/** The same program, with its process id and its whole command line. */
export function foregroundProcessOf(
  shellPid: number,
  table: Map<number, ProcessRow>,
): ForegroundProcess | null {
  const shell = table.get(shellPid);
  if (!shell) {
    return null;
  }
  const leader = table.get(shell.foregroundGroup) ?? shell;
  const { executable, command: commandLine } = leader;
  return {
    pid: leader.pid,
    // A path with a space in it, as under "Application Support", is still one program.
    // And a program that only runs a script goes by the script's name: node running gemini is gemini.
    name: executable === '' ? programName(commandLine) : commandName({ executable, commandLine }),
    executable,
    commandLine,
  };
}

/** Reads `lsof -a -d cwd -Fpn` output into a folder per process id. */
export function parseWorkingFolders(output: string): Map<number, string> {
  const folders = new Map<number, string>();
  let pid: number | null = null;
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1));
    } else if (line.startsWith('n') && pid !== null) {
      folders.set(pid, line.slice(1));
    }
  }
  return folders;
}

/**
 * Which processes ps is asked about: the ones on the sessions' terminals, which
 * are each shell and all it runs. Asked about every process on the machine, ps
 * takes ten times as long, and asked about a list of process ids, forty times.
 * Where a terminal's name is not known, it has to be every process.
 */
export function onTerminals(terminals: ReadonlyArray<string | null>): Array<string> {
  const known = terminals.flatMap((terminal) => (terminal === null ? [] : [terminal]));
  return known.length === terminals.length ? ['-t', known.join(',')] : ['-ax'];
}

/** The processes on these terminals. `terminals` holds one for each session, or null where it is not known. */
export async function readProcessTable(
  terminals: ReadonlyArray<string | null>,
): Promise<Map<number, ProcessRow>> {
  if (terminals.length === 0) {
    return new Map();
  }
  const where = onTerminals(terminals);
  try {
    // Two readings, because each column that can hold spaces has to come last.
    const [whole, started] = await Promise.all([
      run('ps', ['-o', 'pid=,tpgid=,command=', ...where]),
      run('ps', ['-o', 'pid=,comm=', ...where]),
    ]);
    return parseProcessTable(whole.stdout, parseExecutables(started.stdout));
  } catch {
    // ps exits with an error when nothing is on these terminals any more; the next poll catches up.
    return new Map();
  }
}

/** Reads `ps -o pid=,lstart=` output into when each process started, in ms. */
export function parseStartTimes(output: string): Map<number, number> {
  const times = new Map<number, number>();
  for (const line of output.split('\n')) {
    const match = /^\s*(?<pid>\d+)\s+(?<started>\S.*)$/.exec(line);
    const started = Date.parse(match?.groups?.['started'] ?? '');
    if (match?.groups && Number.isFinite(started)) {
      times.set(Number(match.groups['pid']), started);
    }
  }
  return times;
}

/** When each process on these terminals started. */
export async function readStartTimes(
  terminals: ReadonlyArray<string | null>,
): Promise<Map<number, number>> {
  if (terminals.length === 0) {
    return new Map();
  }
  try {
    const { stdout } = await run('ps', ['-o', 'pid=,lstart=', ...onTerminals(terminals)], {
      // The date is read back by its English names.
      env: { ...process.env, LC_ALL: 'C' },
    });
    return parseStartTimes(stdout);
  } catch {
    // ps exits with an error when nothing is on these terminals any more.
    return new Map();
  }
}

/** What is known about a session when it is asked whether its folder has to be read again. */
export interface FolderLook {
  /** The session's shell */
  shellPid: number;
  /** The process in the foreground now, or null if that is not known */
  leaderPid: number | null;
  /** The same at the last check, or null before the first */
  lastLeaderPid: number | null;
  /** True if the session printed something or was typed into since the last check */
  stirred: boolean;
}

/**
 * Whether the folder a session's shell is in may have changed since the last
 * check. Reading it costs a run of lsof, far more than the rest of a check, so
 * it is only read when it may have. A shell changes folder only while it runs
 * something itself: at its prompt, where it is then typed into and prints, or
 * between two programs it starts. While one program stays in the foreground,
 * however much that program prints, the shell is where it was.
 */
export function folderMayHaveChanged(look: FolderLook): boolean {
  const { shellPid, leaderPid, lastLeaderPid, stirred } = look;
  return leaderPid !== lastLeaderPid || (leaderPid === shellPid && stirred);
}

export async function readWorkingFolders(pids: Array<number>): Promise<Map<number, string>> {
  if (pids.length === 0) {
    return new Map();
  }
  try {
    const { stdout } = await run('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn']);
    return parseWorkingFolders(stdout);
  } catch (error) {
    // lsof exits with an error when one of the processes has gone, and still says where the others are.
    const said =
      typeof error === 'object' && error !== null && 'stdout' in error ? error.stdout : '';
    return parseWorkingFolders(typeof said === 'string' ? said : '');
  }
}

/**
 * Decides which program to show as a session's foreground. A shell runs many
 * short programs while it starts up, and showing each would make the row's name
 * flicker. So a program is only shown once it has been in the foreground on two
 * checks in a row; going back to the shell itself shows at once.
 */
export function settledForeground(
  shown: string,
  lastSeen: string,
  seenNow: string,
  shellName: string,
): string {
  if (seenNow === shellName || seenNow === lastSeen) {
    return seenNow;
  }
  return shown;
}
