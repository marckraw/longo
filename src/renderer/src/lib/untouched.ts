// What the window reads of the sessions that have gone untouched. The rules are in @shared/untouched.ts.

import type { SessionStatus } from '@shared/session-state.ts';
import type { Split } from '@shared/split.ts';
import type { SessionId, SessionInfo } from '@shared/types.ts';
import { untouchedSessions, untouchedTimes } from '@shared/untouched.ts';
import type { Untouched, UntouchedAfter } from '@shared/untouched.ts';

/** The part of the store the rules need. */
interface Known {
  sessions: ReadonlyArray<SessionInfo>;
  statuses: Readonly<Record<SessionId, SessionStatus>>;
  splits: ReadonlyArray<Split>;
  settings: { untouchedAfter: UntouchedAfter };
  now: number;
}

/** What is untouched right now, the longest first. */
export function untouchedNow(state: Known): Array<Untouched> {
  return untouchedSessions(
    state.sessions,
    state.statuses,
    state.splits,
    state.settings.untouchedAfter,
    state.now,
  );
}

/** How many sessions are untouched. A split counts each of its sessions. */
export function untouchedCount(state: Known): number {
  return untouchedNow(state).reduce((count, { ids }) => count + ids.length, 0);
}

/** For how long a session has been untouched, or null if it is not. */
export function untouchedTimeOf(state: Known, id: SessionId): number | null {
  return untouchedTimes(untouchedNow(state)).get(id) ?? null;
}
