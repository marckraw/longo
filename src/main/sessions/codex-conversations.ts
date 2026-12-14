// Works out which conversation a running Codex holds, so a restored session
// can resume it. Codex keeps no record of that by process, as Claude Code
// does. What it keeps is one file for each conversation, which says the folder
// it was started in and is written to as the conversation goes on. So the
// conversation is told from the folder and the time: a guess, and only made
// when it cannot be wrong in the common case. This is tied to how Codex works
// today (version 0.177, December 2026): where its files are missing or read
// differently, the session comes back with `codex resume` and no conversation,
// and Codex shows its own list.

import { open, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { isConversationId } from '@shared/session-restore.ts';

/** One of Codex's conversations, as far as its file says. */
export interface CodexThread {
  id: string;
  /** The folder Codex was started in */
  folder: string;
  /** When its file was last written to, in ms */
  updatedAt: number;
}

/** A Codex that is running in the foreground of a session. */
export interface RunningCodex {
  /** Which session it is in */
  key: string;
  /** The folder of the session, which is the folder Codex was started in */
  folder: string;
  /** When it started, in ms */
  startedAt: number;
  /** The conversation it was started with, if its command line names one */
  named: string | null;
}

/** A file can be written a moment before the process is counted as started. */
const CLOCK_SLACK_MS = 2000;
/** The most of a file's first line that is read. It holds the conversation's whole setup. */
const FIRST_LINE_MAX = 512 * 1024;

const metaSchema = z.object({
  type: z.literal('session_meta'),
  payload: z.object({
    id: z.string(),
    cwd: z.string(),
    originator: z.string().optional(),
    // Text for a conversation of your own; something else for one an agent started for itself.
    source: z.unknown().optional(),
  }),
});

/** The folder Codex keeps its files in. CODEX_HOME moves it, as it does for Codex. */
export function codexHome(env: Record<string, string | undefined>, home: string): string {
  const moved = env['CODEX_HOME'];
  return moved === undefined || moved === '' ? join(home, '.codex') : moved;
}

/** The conversation a command line such as `codex resume <id>` names, or null. */
export function namedConversation(commandLine: string): string | null {
  const id = /\sresume\s+(?<id>[0-9a-f]{8}-[0-9a-f-]{27})(?:\s|$)/.exec(commandLine)?.groups?.[
    'id'
  ];
  return id !== undefined && isConversationId(id) ? id : null;
}

/**
 * What the first line of one of Codex's conversation files says, or null if it
 * is not a conversation of your own in the terminal: one from the desktop app,
 * or one an agent started for itself.
 */
export function threadFrom(firstLine: string, updatedAt: number): CodexThread | null {
  try {
    const meta = metaSchema.safeParse(JSON.parse(firstLine));
    if (!meta.success) {
      return null;
    }
    const { id, cwd, originator, source } = meta.data.payload;
    const own = originator === 'codex-tui' && (source === undefined || typeof source === 'string');
    return own && isConversationId(id) ? { id, folder: cwd, updatedAt } : null;
  } catch {
    return null;
  }
}

/**
 * The conversation each running Codex holds, or null where that cannot be
 * told. With one Codex in a folder, it is the conversation in that folder
 * written to most recently since that Codex started. With two in the same
 * folder there is no telling them apart, so each only has the conversation its
 * own command line names.
 */
export function codexConversations(
  running: ReadonlyArray<RunningCodex>,
  threads: ReadonlyArray<CodexThread>,
): Map<string, string | null> {
  const held = new Map<string, string | null>();
  for (const codex of running) {
    const alone = running.filter((other) => other.folder === codex.folder).length === 1;
    const [latest] = alone
      ? threads
          .filter(
            (thread) =>
              thread.folder === codex.folder &&
              thread.updatedAt >= codex.startedAt - CLOCK_SLACK_MS,
          )
          .sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
    held.set(codex.key, latest?.id ?? codex.named);
  }
  return held;
}

async function firstLineOf(file: string): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(
      Buffer.alloc(FIRST_LINE_MAX),
      0,
      FIRST_LINE_MAX,
      0,
    );
    const text = buffer.subarray(0, bytesRead).toString('utf8');
    const end = text.indexOf('\n');
    return end === -1 ? text : text.slice(0, end);
  } finally {
    await handle.close();
  }
}

/**
 * Codex's conversations that were written to since `since`. Its files are
 * kept by the day they began, in folders by year, month and day, and a
 * conversation that is resumed is written to where it began.
 */
export async function readCodexThreads(
  since: number,
  home = codexHome(process.env, homedir()),
): Promise<Array<CodexThread>> {
  let names: Array<string>;
  try {
    names = await readdir(join(home, 'sessions'), { recursive: true });
  } catch {
    return [];
  }
  const files = names.filter((name) => /(?:^|\/)rollout-[^/]+\.jsonl$/.test(name));
  const threads = await Promise.all(
    files.map(async (name): Promise<CodexThread | null> => {
      try {
        const file = join(home, 'sessions', name);
        const { mtimeMs } = await stat(file);
        return mtimeMs < since - CLOCK_SLACK_MS
          ? null
          : threadFrom(await firstLineOf(file), mtimeMs);
      } catch {
        return null;
      }
    }),
  );
  return threads.flatMap((thread) => (thread === null ? [] : [thread]));
}
