import { describe, expect, it } from 'vitest';
import { initialStatus } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';
import { pairOf } from './split.ts';
import type { Split } from './split.ts';
import type { SessionInfo } from './types.ts';
import {
  inUse,
  readUntouchedAfter,
  tidiedMessage,
  tidyAction,
  tidyLine,
  tidyTitle,
  touchedSince,
  untouchedDetail,
  untouchedFor,
  untouchedSessions,
  untouchedTimes,
} from './untouched.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = 100 * DAY;

function info(id: string, more: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id,
    groupId: null,
    givenName: null,
    shellName: 'zsh',
    foreground: 'zsh',
    cwd: '/Users/me',
    createdAt: 0,
    touchedAt: 0,
    resumed: false,
    agentSays: null,
    ...more,
  };
}

function status(more: Partial<SessionStatus> = {}): SessionStatus {
  return { ...initialStatus(0), ...more };
}

const agentDone = status({ agent: true, state: 'done' });

function pair(first: string, second: string): Split {
  return pairOf(first, second, 'beside');
}

describe('a session in use', () => {
  it('is an agent that works, waits for you, or has left something running', () => {
    const claude = info('a', { foreground: 'claude' });
    expect(inUse(claude, status({ agent: true, state: 'working' }))).toBe(true);
    expect(inUse(claude, status({ agent: true, state: 'needs-you' }))).toBe(true);
    expect(inUse(claude, status({ agent: true, state: 'background' }))).toBe(true);
    expect(inUse(claude, status({ agent: true, state: 'failed', record: 'left-running' }))).toBe(
      true,
    );
    expect(inUse(claude, agentDone)).toBe(false);
    expect(inUse(claude, status({ agent: true, state: 'failed' }))).toBe(false);
  });

  it('is a shell that runs a command, and not one at its prompt', () => {
    expect(inUse(info('a', { foreground: 'pnpm' }), status())).toBe(true);
    expect(inUse(info('a'), status())).toBe(false);
  });
});

describe('untouched sessions', () => {
  it('are those at rest and not touched for the time chosen, the longest first', () => {
    const sessions = [
      info('fresh', { touchedAt: now - HOUR }),
      info('two', { touchedAt: now - 2 * DAY }),
      info('six', { touchedAt: now - 6 * DAY, foreground: 'claude' }),
      info('almost', { touchedAt: now - 2 * DAY + 1000 }),
    ];
    const statuses = { fresh: status(), two: status(), six: agentDone, almost: status() };
    expect(untouchedSessions(sessions, statuses, [], 'two-days', now)).toEqual([
      { ids: ['six'], forMs: 6 * DAY },
      { ids: ['two'], forMs: 2 * DAY },
    ]);
    expect(untouchedSessions(sessions, statuses, [], 'week', now)).toEqual([]);
    expect(untouchedSessions(sessions, statuses, [], 'day', now).map(({ ids }) => ids)).toEqual([
      ['six'],
      ['two'],
      ['almost'],
    ]);
  });

  it('are none when the choice is never', () => {
    const sessions = [info('a', { touchedAt: 0 })];
    expect(untouchedSessions(sessions, { a: status() }, [], 'never', now)).toEqual([]);
  });

  it('leave out a session in use, however long it has been', () => {
    const sessions = [
      info('server', { foreground: 'pnpm' }),
      info('asking', { foreground: 'claude' }),
      info('quiet'),
    ];
    const statuses = {
      server: status(),
      asking: status({ agent: true, state: 'needs-you' }),
      quiet: status(),
    };
    expect(untouchedSessions(sessions, statuses, [], 'day', now).map(({ ids }) => ids)).toEqual([
      ['quiet'],
    ]);
  });

  it('count typing since the app started, which the main process has not been told yet', () => {
    const sessions = [info('a', { touchedAt: now - 5 * DAY })];
    const typed = { a: status({ lastInputAt: now - HOUR }) };
    expect(untouchedSessions(sessions, typed, [], 'two-days', now)).toEqual([]);
  });

  it('do not judge a session whose state is not known yet', () => {
    expect(untouchedSessions([info('a')], {}, [], 'day', now)).toEqual([]);
  });

  it('count the two sessions of a pair as one', () => {
    const sessions = [
      info('agent', { touchedAt: now - HOUR, foreground: 'claude' }),
      info('shell', { touchedAt: now - 9 * DAY }),
      info('old agent', { touchedAt: now - 4 * DAY, foreground: 'claude' }),
      info('old shell', { touchedAt: now - 3 * DAY }),
      info('server', { touchedAt: now - 8 * DAY, foreground: 'pnpm' }),
      info('its agent', { touchedAt: now - 8 * DAY, foreground: 'claude' }),
    ];
    const statuses = {
      agent: agentDone,
      shell: status(),
      'old agent': agentDone,
      'old shell': status(),
      server: status(),
      'its agent': agentDone,
    };
    const splits = [
      pair('agent', 'shell'),
      pair('old agent', 'old shell'),
      pair('its agent', 'server'),
    ];
    // Touching either touches both; a pair is at rest only when both are.
    const found = untouchedSessions(sessions, statuses, splits, 'two-days', now);
    expect(found).toEqual([{ ids: ['old agent', 'old shell'], forMs: 3 * DAY }]);
    expect(untouchedTimes(found)).toEqual(
      new Map([
        ['old agent', 3 * DAY],
        ['old shell', 3 * DAY],
      ]),
    );
  });
});

describe('the words', () => {
  it('count whole days, and never less than one', () => {
    expect(untouchedFor(DAY)).toBe('1 day');
    expect(untouchedFor(2 * DAY - 1)).toBe('1 day');
    expect(untouchedFor(2 * DAY)).toBe('2 days');
    expect(untouchedFor(6.9 * DAY)).toBe('6 days');
    expect(untouchedDetail(3 * DAY)).toBe('Untouched for 3 days');
  });

  it('say one session as one', () => {
    expect(tidyLine(1)).toBe('1 untouched session');
    expect(tidyLine(5)).toBe('5 untouched sessions');
    expect(tidyTitle(5, 'two-days')).toBe('5 sessions untouched for 2 days or more');
    expect(tidyTitle(1, 'week')).toBe('1 session untouched for 1 week or more');
    expect(tidyAction(4)).toBe('Close 4 sessions');
    expect(tidyAction(1)).toBe('Close 1 session');
    expect(tidyAction(0)).toBe('Keep all');
    expect(tidiedMessage(4)).toBe('Closed 4 sessions.');
  });

  it('read a saved choice, and take anything else as two days', () => {
    expect(readUntouchedAfter('week')).toBe('week');
    expect(readUntouchedAfter('never')).toBe('never');
    expect(readUntouchedAfter(undefined)).toBe('two-days');
    expect(readUntouchedAfter('fortnight')).toBe('two-days');
  });
});

describe('what the main process is told was touched', () => {
  const since = 1000;
  const settledAt = 500;

  it('is a session you typed in, one that worked, and one in use', () => {
    const sessions = [
      info('typed'),
      info('worked', { foreground: 'claude' }),
      info('working', { foreground: 'claude' }),
      info('server', { foreground: 'pnpm' }),
      info('quiet'),
      info('before', { foreground: 'claude' }),
    ];
    const statuses = {
      typed: status({ lastInputAt: 1500 }),
      worked: status({ agent: true, state: 'done', workedAt: 1200 }),
      working: status({ agent: true, state: 'working', workedAt: 100 }),
      server: status(),
      quiet: status({ lastInputAt: 900 }),
      before: status({ agent: true, state: 'done', workedAt: 900 }),
    };
    expect(touchedSince(sessions, statuses, since, settledAt, 2000)).toEqual([
      'typed',
      'worked',
      'working',
      'server',
    ]);
  });

  it('does not take an agent coming back after a restart for work', () => {
    const sessions = [info('codex', { foreground: 'codex' }), info('typed')];
    const statuses = {
      // It redrew its conversation three seconds after the app opened.
      codex: status({ agent: true, state: 'working', workedAt: 3000 }),
      typed: status({ lastInputAt: 4000 }),
    };
    expect(touchedSince(sessions, statuses, 0, 20_000, 10_000)).toEqual(['typed']);
    // Once the app has settled, what it did then still does not count.
    const done = { ...statuses, codex: status({ agent: true, state: 'done', workedAt: 3000 }) };
    expect(touchedSince(sessions, done, 0, 20_000, 30_000)).toEqual(['typed']);
    // Work after that does.
    const again = { ...statuses, codex: status({ agent: true, state: 'done', workedAt: 25_000 }) };
    expect(touchedSince(sessions, again, 0, 20_000, 30_000)).toEqual(['codex', 'typed']);
  });
});
