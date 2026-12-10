// Finds out, for each session, which program is in the foreground and which
// folder its shell is in. Both come from the operating system, because a shell
// does not announce them.

import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

interface ProcessRow {
  pid: number;
  /** The process group in the foreground of this process's terminal */
  foregroundGroup: number;
  command: string;
}

/** Reads `ps -o pid=,tpgid=,command=` output. */
export function parseProcessTable(output: string): Map<number, ProcessRow> {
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

/** The same program, with its process id: what an agent's own records are filed under. */
export function foregroundProcessOf(
  shellPid: number,
  table: Map<number, ProcessRow>,
): { pid: number; name: string } | null {
  const shell = table.get(shellPid);
  if (!shell) {
    return null;
  }
  const leader = table.get(shell.foregroundGroup) ?? shell;
  return { pid: leader.pid, name: programName(leader.command) };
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

export async function readProcessTable(): Promise<Map<number, ProcessRow>> {
  const { stdout } = await run('ps', ['-ax', '-o', 'pid=,tpgid=,command=']);
  return parseProcessTable(stdout);
}

export async function readWorkingFolders(pids: Array<number>): Promise<Map<number, string>> {
  if (pids.length === 0) {
    return new Map();
  }
  try {
    const { stdout } = await run('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn']);
    return parseWorkingFolders(stdout);
  } catch {
    // lsof exits with an error when one of the processes has gone; the next poll catches up.
    return new Map();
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
