// Reads what a running Claude Code says about itself: which conversation it
// holds, so a restored session can resume it, and what it is doing, so a turn
// that is over is not called done while something it started is still running. Claude
// Code keeps a small file for each copy of itself that is running, named after
// its process id. This is tied to how Claude Code works today (version 2.1,
// December 2026): where the file is missing or reads differently, the session
// simply comes back without its agent, and says done as soon as its turn is over.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { isConversationId } from '@shared/session-restore.ts';
import type { RecordActivity } from '@shared/session-state.ts';

const runningCopySchema = z.object({ sessionId: z.string(), status: z.string().optional() });

/** What one of those files says. */
export interface RunningCopy {
  /** The conversation it holds, or null if the file does not name one */
  conversation: string | null;
  /** What it says it is doing, or null if it does not say, or says something we do not know */
  activity: RecordActivity | null;
}

const NOTHING_TOLD: RunningCopy = { conversation: null, activity: null };

/**
 * The statuses Claude Code 2.1 was seen to write. "busy" during a turn, and
 * for as long as an agent it started runs on after the turn. "idle" when
 * nothing is going on. "shell" when the turn is over but a command it started
 * in the background is still running.
 */
const ACTIVITIES = new Map<string, RecordActivity>([
  ['busy', 'busy'],
  ['idle', 'idle'],
  ['shell', 'left-running'],
]);

/** The folder Claude Code keeps those files in. CLAUDE_CONFIG_DIR moves it, as it does for Claude Code. */
export function runningCopiesFolder(env: Record<string, string | undefined>, home: string): string {
  const moved = env['CLAUDE_CONFIG_DIR'];
  return join(moved === undefined || moved === '' ? join(home, '.claude') : moved, 'sessions');
}

/** What one of those files says, or nothing at all if it cannot be read as one. */
export function runningCopyFrom(file: string): RunningCopy {
  try {
    const parsed = runningCopySchema.safeParse(JSON.parse(file));
    if (!parsed.success) {
      return NOTHING_TOLD;
    }
    const { sessionId, status } = parsed.data;
    return {
      conversation: isConversationId(sessionId) ? sessionId : null,
      activity: status === undefined ? null : (ACTIVITIES.get(status) ?? null),
    };
  } catch {
    return NOTHING_TOLD;
  }
}

/** The conversation named in one of those files, or null if it does not name one. */
export function conversationFrom(file: string): string | null {
  return runningCopyFrom(file).conversation;
}

/** What the Claude Code with this process id says about itself, as far as that can be told. */
export async function readRunningCopy(pid: number): Promise<RunningCopy> {
  try {
    const folder = runningCopiesFolder(process.env, homedir());
    return runningCopyFrom(await readFile(join(folder, `${pid}.json`), 'utf8'));
  } catch {
    return NOTHING_TOLD;
  }
}
