// Sessions you have stopped using. A session is touched when you type in it,
// and when its agent or its command works. One that has been at rest and not
// touched for the time set in Settings is untouched: its row says so, and the
// sidebar offers to tidy up. Looking at a session does not touch it. The app
// only shows what has gone quiet: it never closes a session by itself.

import { hasLeftSomethingRunning } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';
import { partnerOf } from './split.ts';
import type { Split } from './split.ts';
import type { SessionId, SessionInfo } from './types.ts';

/** How long a session may go untouched before it is called that. `never` turns it off. */
export const UNTOUCHED_AFTER = ['day', 'two-days', 'week', 'never'] as const;
export type UntouchedAfter = (typeof UNTOUCHED_AFTER)[number];

export const UNTOUCHED_AFTER_DEFAULT: UntouchedAfter = 'two-days';

const DAY_MS = 86_400_000;

/** What each choice is called in Settings. */
export const UNTOUCHED_AFTER_WORDS: Record<UntouchedAfter, string> = {
  day: '1 day',
  'two-days': '2 days',
  week: '1 week',
  never: 'Never',
};

/** The time a choice stands for, or null for never. */
export function untouchedAfterMs(after: UntouchedAfter): number | null {
  switch (after) {
    case 'day':
      return DAY_MS;
    case 'two-days':
      return 2 * DAY_MS;
    case 'week':
      return 7 * DAY_MS;
    case 'never':
      return null;
  }
}

/** Reads a saved choice. Anything else is the usual one. */
export function readUntouchedAfter(value: string | undefined): UntouchedAfter {
  return UNTOUCHED_AFTER.find((after) => after === value) ?? UNTOUCHED_AFTER_DEFAULT;
}

/**
 * True while a session is in use, however long that has been: its agent is
 * working, waiting for your answer or has left something running, or its shell
 * is running a command.
 */
export function inUse(info: SessionInfo, status: SessionStatus): boolean {
  if (status.agent) {
    return (
      status.state === 'working' ||
      status.state === 'needs-you' ||
      status.state === 'background' ||
      hasLeftSomethingRunning(status)
    );
  }
  return info.foreground !== info.shellName;
}

/** When a session was last touched, as far as the window knows: what was kept, or your typing since. */
export function touchedAt(info: SessionInfo, status: SessionStatus): number {
  return Math.max(info.touchedAt, status.lastInputAt);
}

/** One session, or the two of a pair, that have gone untouched, and for how long. */
export interface Untouched {
  ids: Array<SessionId>;
  forMs: number;
}

/**
 * What is untouched, the longest first. The two sessions of a pair count as
 * one: touching either touches both, and the pair is at rest only when both are.
 */
export function untouchedSessions(
  sessions: ReadonlyArray<SessionInfo>,
  statuses: Readonly<Record<SessionId, SessionStatus>>,
  splits: ReadonlyArray<Split>,
  after: UntouchedAfter,
  now: number,
): Array<Untouched> {
  const limit = untouchedAfterMs(after);
  if (limit === null) {
    return [];
  }
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const counted = new Set<SessionId>();
  const found: Array<Untouched> = [];
  for (const session of sessions) {
    if (counted.has(session.id)) {
      continue;
    }
    const partner = byId.get(partnerOf(splits, session.id) ?? '');
    const members = partner === undefined ? [session] : [session, partner];
    let touched = 0;
    let atRest = true;
    for (const member of members) {
      counted.add(member.id);
      const status = statuses[member.id];
      // A session whose state is not known yet is not judged.
      if (status === undefined || inUse(member, status)) {
        atRest = false;
      } else {
        touched = Math.max(touched, touchedAt(member, status));
      }
    }
    if (atRest && now - touched >= limit) {
      found.push({ ids: members.map((member) => member.id), forMs: now - touched });
    }
  }
  return found.sort((a, b) => b.forMs - a.forMs);
}

/** For how long each untouched session has been that, by its id. */
export function untouchedTimes(untouched: ReadonlyArray<Untouched>): Map<SessionId, number> {
  return new Map(untouched.flatMap(({ ids, forMs }) => ids.map((id) => [id, forMs])));
}

/** "3 days": whole days, and never less than one. */
export function untouchedFor(forMs: number): string {
  const days = Math.max(1, Math.floor(forMs / DAY_MS));
  return days === 1 ? '1 day' : `${days} days`;
}

/** What an untouched row says on its second line. */
export function untouchedDetail(forMs: number): string {
  return `Untouched for ${untouchedFor(forMs)}`;
}

function sessionsWord(count: number): string {
  return count === 1 ? '1 session' : `${count} sessions`;
}

/** The line at the foot of the sidebar. */
export function tidyLine(count: number): string {
  return count === 1 ? '1 untouched session' : `${count} untouched sessions`;
}

/** The heading of the list to tidy from. */
export function tidyTitle(count: number, after: UntouchedAfter): string {
  return `${sessionsWord(count)} untouched for ${UNTOUCHED_AFTER_WORDS[after].toLowerCase()} or more`;
}

/** What the button says for the sessions that are ticked. With none, every session is kept. */
export function tidyAction(count: number): string {
  return count === 0 ? 'Keep all' : `Close ${sessionsWord(count)}`;
}

/** What the app says once it has closed them. */
export function tidiedMessage(count: number): string {
  return `Closed ${sessionsWord(count)}.`;
}

/**
 * The sessions touched since `since`, for the main process to keep. Typing
 * always counts. Work counts once the app has been open until `settledAt`: in
 * its first moments an agent coming back from a restart redraws its
 * conversation, and that is not work.
 */
export function touchedSince(
  sessions: ReadonlyArray<SessionInfo>,
  statuses: Readonly<Record<SessionId, SessionStatus>>,
  since: number,
  settledAt: number,
  now: number,
): Array<SessionId> {
  return sessions.flatMap((session) => {
    const status = statuses[session.id];
    if (status === undefined) {
      return [];
    }
    const typed = status.lastInputAt > since;
    const worked =
      now >= settledAt && (inUse(session, status) || status.workedAt > Math.max(since, settledAt));
    return typed || worked ? [session.id] : [];
  });
}
