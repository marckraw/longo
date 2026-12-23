// Whether closing a session asks first, and in which words. It asks when
// something would be cut off: an agent's turn, what an agent left running, or a
// command of your own, such as a dev server.

import { agentOf } from './agents.ts';
import { shortFolder } from './session-labels.ts';
import { midTurn } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';

/** What a session's shell is running, seen at the moment of closing. */
export interface Running {
  /** The program in the foreground, or null with the shell at its prompt */
  program: string | null;
  cwd: string;
  home: string;
}

const KEPT = 'The conversation is kept, and can be resumed in another session.';

/** What to say before closing a session, or null when it can close at once. */
export function closeWarning(status: SessionStatus, running: Running): string | null {
  if (!status.agent) {
    const { program, cwd, home } = running;
    // An agent that has only just started has done nothing yet.
    if (program === null || agentOf(program) !== null) {
      return null;
    }
    return `${program} is still running in ${shortFolder(cwd, home)}. Closing the session stops it.`;
  }
  if (!midTurn(status)) {
    return null;
  }
  if (status.state === 'needs-you') {
    return `Its agent is waiting for your answer. Closing the session stops it in the middle of its turn. ${KEPT}`;
  }
  if (status.state === 'working') {
    return `Its agent is still working. Closing the session stops it in the middle of its turn. ${KEPT}`;
  }
  return `Its agent has finished its turn, but something it started is still running. Closing the session stops that too. ${KEPT}`;
}
