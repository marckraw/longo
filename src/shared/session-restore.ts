// Bringing sessions back after a restart. A session's shell ends with the app,
// so what comes back is the session with a new shell: in the same place in the
// sidebar, under the same name, in the same folder, showing what it showed. If
// it held an agent, the agent can be started again with the conversation it had.

import { readAgentOptions } from './agent-options.ts';
import { fitToType, shellWord } from './running-command.ts';
import type { GroupId, SessionId } from './types.ts';

export interface RestorableSession {
  id: SessionId;
  groupId: GroupId | null;
  givenName: string | null;
  cwd: string;
  createdAt: number;
  /** When it was last touched, in ms: typed in, or at work */
  touchedAt: number;
  /** The conversation its Claude Code held when it was last seen, or null if it had none then */
  conversation: string | null;
  /**
   * What it had in the foreground when it was last seen, as it would be typed,
   * or null if its shell was idle. For Codex this is the command that resumes
   * its conversation. An agent's options are read from it.
   */
  running: string | null;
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
    .map(({ id, groupId, givenName, cwd, createdAt, touchedAt, conversation, running }) => ({
      id,
      groupId: groupId !== null && groups.has(groupId) ? groupId : null,
      givenName,
      cwd: folderExists(cwd) ? cwd : home,
      createdAt,
      touchedAt,
      conversation,
      running,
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
 * What to type into a restored session's shell to get its Claude Code back
 * with the conversation it had, or null if it had none. `running` is the
 * command it was running with, for its options. `program` is how the agent is
 * started, for runs that put a stand-in in its place.
 */
export function resumeCommand(
  conversation: string | null,
  running: string | null = null,
  program = 'claude',
): string | null {
  if (conversation === null || !isConversationId(conversation)) {
    return null;
  }
  const started = program === 'claude' ? program : shellWord(program);
  const { options } = readAgentOptions('claude', running ?? '');
  return [started, '--resume', conversation, ...options].join(' ');
}

const CODEX_RESUME = /^codex resume(?: (?<conversation>[A-Za-z0-9][A-Za-z0-9-]{7,63}))?(?= -|$)/;

/**
 * The command that brings a Codex back: with its conversation when that is
 * known, and otherwise without, which makes Codex show its own list of the
 * conversations in the folder. `running` is the command it was running with,
 * for its options.
 */
export function codexResume(conversation: string | null, running = ''): string {
  const { options } = readAgentOptions('codex', running);
  const known = conversation !== null && isConversationId(conversation) ? [conversation] : [];
  return ['codex', 'resume', ...known, ...options].join(' ');
}

/**
 * The command that resumes a Codex, if that is what was kept. Only a line that
 * is understood to its end is ever run: it is typed into a shell.
 */
function keptCodex(running: string | null): string | null {
  const resumes = running === null ? null : CODEX_RESUME.exec(running);
  if (running === null || resumes === null || !readAgentOptions('codex', running).whole) {
    return null;
  }
  return codexResume(resumes.groups?.['conversation'] ?? null, running);
}

/** The command that starts a Claude Code the way `running` did, without what it was asked. */
export function claudeStart(running: string): string {
  return ['claude', ...readAgentOptions('claude', running).options].join(' ');
}

/** How the agents are started, for runs that put stand-ins in their place. */
export interface AgentPrograms {
  claude?: string | undefined;
  codex?: string | undefined;
}

/** What is done about the thing a restored session was running. */
export interface RestoreAction {
  /** A command to run in its new shell, or null */
  run: string | null;
  /** A command to type at its new prompt and leave for you, or null */
  offer: string | null;
}

/**
 * What a restored session gets back of what it was running. An agent the app
 * knows how to resume is run again with its conversation, if `resumeAgents`
 * allows: resuming a conversation changes nothing by itself. Everything else
 * is only offered: typed at the prompt and left there, because a server, a
 * deploy or a script can do something you did not mean to do twice.
 */
export function restoreAction(
  session: Pick<RestorableSession, 'conversation' | 'running'>,
  resumeAgents: boolean,
  programs: AgentPrograms = {},
): RestoreAction {
  const claude = resumeCommand(session.conversation, session.running, programs.claude);
  const running = session.running === null ? null : fitToType(session.running);
  const codex =
    keptCodex(running)?.replace(/^codex/, () => shellWord(programs.codex ?? 'codex')) ?? null;
  const agent = claude ?? codex;
  if (agent !== null) {
    return resumeAgents ? { run: agent, offer: null } : { run: null, offer: agent };
  }
  return { run: null, offer: running };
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

/** The longest command the line under it quotes in full. */
const QUOTED_MAX = 80;

/** The line after that one, when what the session was running has been typed at its prompt. */
export function offeredNotice(offered: string): string {
  const quoted =
    offered.length > QUOTED_MAX ? `${offered.slice(0, QUOTED_MAX - 1).trimEnd()}…` : offered;
  return `It was running ${quoted}. Press Enter to run it again.`;
}
