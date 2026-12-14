// Which coding agent a program is, and what a session's row shows for the
// program in it. A program is known by the name it was started as.

import type { SessionInfo } from './types.ts';

/** An agent with a mark of its own, or `other` for one that is known only to be an agent. */
export type AgentMark = 'claude' | 'codex' | 'gemini' | 'antigravity' | 'other';

/** The names agents are started as. */
const AGENTS: ReadonlyMap<string, AgentMark> = new Map([
  ['claude', 'claude'],
  ['codex', 'codex'],
  ['gemini', 'gemini'],
  ['agy', 'antigravity'],
  ['antigravity', 'antigravity'],
  ['opencode', 'other'],
  ['aider', 'other'],
  ['amp', 'other'],
  ['goose', 'other'],
]);

export const AGENT_MARK_NAMES: Record<AgentMark, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
  other: 'Agent',
};

/** The agent a foreground program is, or null if it is not one. */
export function agentOf(foreground: string): AgentMark | null {
  return AGENTS.get(foreground.toLocaleLowerCase()) ?? null;
}

/**
 * What the marker at the start of a row stands for: an agent, by its own mark,
 * a command you ran yourself, or a shell waiting at its prompt.
 */
export type RowMark = { kind: 'agent'; agent: AgentMark } | { kind: 'command' } | { kind: 'shell' };

/** What a session's marker stands for. `agent` is whether its status says an agent is in front. */
export function rowMark(
  info: Pick<SessionInfo, 'foreground' | 'shellName'>,
  agent: boolean,
): RowMark {
  if (agent) {
    // A status can be told an agent is there before its program has a name we know.
    return { kind: 'agent', agent: agentOf(info.foreground) ?? 'other' };
  }
  const idle = info.foreground === '' || info.foreground === info.shellName;
  return idle ? { kind: 'shell' } : { kind: 'command' };
}
