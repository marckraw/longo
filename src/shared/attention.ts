// Which sessions are waiting on you, which have finished, and what to say about
// each when you are in another app. Pure, so the rules can be tested without a
// window or a Dock.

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

/** What a notification says of a session whose agent has finished. */
export const FINISHED_WORDS = 'Done';

/** A session whose agent has finished its turn, with nothing left running behind it. */
export interface Finished {
  id: SessionId;
  name: string;
  /** Its group's name, or null */
  group: string | null;
  /** When it finished, in ms. It tells the end of one turn from the end of the next. */
  at: number;
}

/** The sessions whose agent has finished a turn and wants nothing, in the order given. */
export function finishedSessions(
  sessions: ReadonlyArray<SessionInfo>,
  groups: ReadonlyArray<Group>,
  statuses: Readonly<Record<SessionId, SessionStatus>>,
): Array<Finished> {
  return sessions.flatMap((session): Array<Finished> => {
    const status = statuses[session.id];
    // An agent that has not worked since it started is ready, not finished.
    if (!status?.agent || status.state !== 'done' || status.workedAt === 0) {
      return [];
    }
    return [
      {
        id: session.id,
        name: sessionName(session, status),
        group: groups.find((group) => group.id === session.groupId)?.name ?? null,
        at: status.since,
      },
    ];
  });
}

/** The sessions that have finished since the last look: the ones worth a notification. */
export function newlyFinished(
  before: ReadonlyArray<Finished>,
  now: ReadonlyArray<Finished>,
): Array<Finished> {
  return now.filter(
    (finished) =>
      !before.some((earlier) => earlier.id === finished.id && earlier.at === finished.at),
  );
}

/** The sessions whose "Done" is out of date: they went back to work, finished again, or are gone. */
export function noLongerFinished(
  before: ReadonlyArray<Finished>,
  now: ReadonlyArray<Finished>,
): Array<SessionId> {
  return before.flatMap((earlier) =>
    now.some((finished) => finished.id === earlier.id && finished.at === earlier.at)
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

/** The session's name, its group, and that it is done. */
export function finishedWords(finished: Finished): NotificationWords {
  return { title: finished.name, subtitle: finished.group ?? '', body: FINISHED_WORDS };
}
