// Finds out which conversation a running Claude Code holds, so a restored
// session can resume it. Claude Code keeps a small file for each copy of itself
// that is running, named after its process id. This is tied to how Claude Code
// works today (version 2.1, December 2026): where the file is missing or reads
// differently, the session simply comes back without its agent.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { isConversationId } from '@shared/session-restore.ts';

const runningCopySchema = z.object({ sessionId: z.string() });

/** The folder Claude Code keeps those files in. CLAUDE_CONFIG_DIR moves it, as it does for Claude Code. */
export function runningCopiesFolder(env: Record<string, string | undefined>, home: string): string {
  const moved = env['CLAUDE_CONFIG_DIR'];
  return join(moved === undefined || moved === '' ? join(home, '.claude') : moved, 'sessions');
}

/** The conversation named in one of those files, or null if it does not name one. */
export function conversationFrom(file: string): string | null {
  try {
    const parsed = runningCopySchema.safeParse(JSON.parse(file));
    return parsed.success && isConversationId(parsed.data.sessionId) ? parsed.data.sessionId : null;
  } catch {
    return null;
  }
}

/** The conversation the Claude Code with this process id holds, or null if that cannot be told. */
export async function readConversation(pid: number): Promise<string | null> {
  try {
    const folder = runningCopiesFolder(process.env, homedir());
    return conversationFrom(await readFile(join(folder, `${pid}.json`), 'utf8'));
  } catch {
    return null;
  }
}
