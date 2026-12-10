// Bringing sessions back after a restart. A session's shell ends with the app,
// so what comes back is the session with a new shell: in the same place in the
// sidebar, under the same name, in the same folder, showing what it showed. If
// it held an agent, the agent can be started again with the conversation it had.

import type { GroupId, SessionId } from './types.ts';

export interface RestorableSession {
  id: SessionId;
  groupId: GroupId | null;
  givenName: string | null;
  cwd: string;
  createdAt: number;
  /** The conversation its agent held when it was last seen, or null if it had no agent then */
  conversation: string | null;
}

/**
 * How each saved session comes back. A session whose group has gone comes back
 * with no group, and one whose folder has gone starts in the home folder.
 */
export function restorePlan(
  saved: ReadonlyArray<RestorableSession>,
  groupIds: ReadonlyArray<GroupId>,
  folderExists: (folder: string) => boolean,
  home: string,
): Array<RestorableSession> {
  const groups = new Set(groupIds);
  return saved
    .map(({ id, groupId, givenName, cwd, createdAt, conversation }) => ({
      id,
      groupId: groupId !== null && groups.has(groupId) ? groupId : null,
      givenName,
      cwd: folderExists(cwd) ? cwd : home,
      createdAt,
      conversation,
    }))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * A conversation's id is typed into a shell to resume it, so only what an id
 * is made of is let through: letters, digits and dashes.
 */
export function isConversationId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(value);
}

/**
 * What to type into a restored session's shell to get its agent back with the
 * conversation it had, or null if it had none. Only Claude Code for now.
 * `program` is how the agent is started, for runs that put a stand-in in its place.
 */
export function resumeCommand(conversation: string | null, program = 'claude'): string | null {
  if (conversation === null || !isConversationId(conversation)) {
    return null;
  }
  const started = program === 'claude' ? program : `'${program.replaceAll("'", String.raw`'\''`)}'`;
  return `${started} --resume ${conversation}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "10 Dec at 20:41", in this Mac's time zone. */
export function savedAtWords(savedAt: number): string {
  const date = new Date(savedAt);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${date.getDate()} ${MONTHS[date.getMonth()] ?? ''} at ${hours}:${minutes}`;
}

/** The line a restored terminal prints between what it showed before and its new shell. */
export function restoredNotice(savedAt: number): string {
  return `Restored. Above is this session as it was on ${savedAtWords(savedAt)}.`;
}
