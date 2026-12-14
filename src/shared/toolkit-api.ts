// What the window can ask about toolkits. Part of the contract in ipc.ts.

import type { Landscape, SessionToolkit, ToolkitAgent, ToolkitLook } from './toolkit.ts';
import type { SessionId } from './types.ts';

export interface ToolkitApi {
  /**
   * The toolkit of the agent in a session, or null if it has none. It answers
   * at once with what is known. If the agent has to be asked, that happens
   * after, and `onChange` says when there is something new.
   */
  session: (id: SessionId, how: ToolkitLook) => Promise<SessionToolkit | null>;
  /** Every agent's toolkit in one folder, or null if there is no such folder */
  landscape: (folder: string, how: ToolkitLook) => Promise<Landscape | null>;
  /** Shows a skill's SKILL.md in the Finder */
  showSkill: (agent: ToolkitAgent, folder: string, name: string) => Promise<void>;
  onChange: (listener: () => void) => () => void;
}

export const toolkitChannels = {
  session: 'toolkit:session',
  landscape: 'toolkit:landscape',
  openSkill: 'toolkit:show-skill',
  changed: 'toolkit:changed',
} as const;
