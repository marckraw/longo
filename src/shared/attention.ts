// Which sessions are waiting on you, and what to say about each when you are
// in another app. Pure, so the rules can be tested without a window or a Dock.

import { sessionName } from './session-labels.ts';
import { STOPPED_MESSAGE } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';
import type { Group, SessionId, SessionInfo } from './types.ts';

/** A session that wants you back: its agent is asking something, or its turn failed. */
export interface Waiting {
  id: SessionId;
  name: string;
  /** Its group's name, or null */
  group: string | null;
  /** What the agent is asking, or what went wrong */
  says: string;
  why: 'needs-you' | 'failed';
}

/** The sessions that are waiting on you, in the order given. */
export function waitingSessions(
  sessions: ReadonlyArray<SessionInfo>,
  groups: ReadonlyArray<Group>,
  statuses: Readonly<Record<SessionId, SessionStatus>>,
): Array<Waiting> {
  return sessions.flatMap((session): Array<Waiting> => {
    const status = statuses[session.id];
    if (!status) {
      return [];
    }
    const asking = status.agent && status.state === 'needs-you';
    if (!asking && status.state !== 'failed') {
      return [];
    }
    const fallback = asking ? 'Waiting for your answer' : STOPPED_MESSAGE;
    return [
      {
        id: session.id,
        name: sessionName(session, status),
        group: groups.find((group) => group.id === session.groupId)?.name ?? null,
        says: status.message === '' ? fallback : status.message,
        why: asking ? 'needs-you' : 'failed',
      },
    ];
  });
}

/**
 * The sessions that have started waiting since the last look: the ones worth
 * a notification. One that was asking and has now failed counts again.
 */
export function newlyWaiting(
  before: ReadonlyArray<Waiting>,
  now: ReadonlyArray<Waiting>,
): Array<Waiting> {
  return now.filter(
    (waiting) =>
      !before.some((earlier) => earlier.id === waiting.id && earlier.why === waiting.why),
  );
}

/** The sessions whose notification is out of date: they stopped waiting, or wait for something else. */
export function noLongerWaiting(
  before: ReadonlyArray<Waiting>,
  now: ReadonlyArray<Waiting>,
): Array<SessionId> {
  return before.flatMap((earlier) =>
    now.some((waiting) => waiting.id === earlier.id && waiting.why === earlier.why)
      ? []
      : [earlier.id],
  );
}

export interface NotificationWords {
  title: string;
  /** The line under the title, or '' for a session with no group */
  subtitle: string;
  body: string;
}

/** The session's name, its group, and what its row says. */
export function notificationWords(waiting: Waiting): NotificationWords {
  return { title: waiting.name, subtitle: waiting.group ?? '', body: waiting.says };
}
