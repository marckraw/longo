import { describe, expect, it } from 'vitest';
import {
  finishedSessions,
  finishedWords,
  newlyFinished,
  newlyWaiting,
  noLongerFinished,
  noLongerWaiting,
  notificationWords,
  waitingSessions,
} from './attention.ts';
import type { Finished, Waiting } from './attention.ts';
import { initialStatus } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';
import type { Group, SessionInfo } from './types.ts';

function info(id: string, more: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id,
    groupId: null,
    givenName: null,
    shellName: 'zsh',
    foreground: 'claude',
    cwd: '/Users/me',
    createdAt: 0,
    touchedAt: 0,
    resumed: false,
    agentSays: null,
    ...more,
  };
}

function status(more: Partial<SessionStatus>): SessionStatus {
  return { ...initialStatus(0), agent: true, ...more };
}

const backpack: Group = { id: 'g', name: 'Backpack', collapsed: false, position: 0 };
const fix: Waiting = {
  id: 'fix',
  name: 'Fix preset sync',
  group: 'Backpack',
  says: 'Asks to run git push origin master',
  why: 'needs-you',
};
const logo: Waiting = {
  id: 'logo',
  name: 'Logo swap',
  group: null,
  says: 'API Error: 529',
  why: 'failed',
};

describe('waitingSessions', () => {
  it('lists the sessions that are asking something or have failed, and no others', () => {
    const sessions = [
      info('fix', { groupId: 'g' }),
      info('graph'),
      info('logo', { givenName: 'Logo swap' }),
      info('shell', { foreground: 'zsh' }),
    ];
    const statuses = {
      fix: status({
        state: 'needs-you',
        topic: 'Fix preset sync',
        message: 'Asks to run git push origin master',
      }),
      graph: status({ state: 'working', topic: 'Graph view' }),
      logo: status({ state: 'failed', message: 'API Error: 529' }),
      shell: status({ agent: false }),
    };
    expect(waitingSessions(sessions, [backpack], statuses)).toEqual([fix, logo]);
  });

  it('says something even when the agent did not', () => {
    const sessions = [info('a'), info('b', { foreground: 'zsh' })];
    const statuses = {
      a: status({ state: 'needs-you' }),
      // An agent that died leaves a failed shell behind.
      b: status({ agent: false, state: 'failed' }),
    };
    expect(waitingSessions(sessions, [], statuses).map((waiting) => waiting.says)).toEqual([
      'Waiting for your answer',
      'Stopped while it was working',
    ]);
  });

  it('does not count a shell that is merely marked as needing you', () => {
    expect(
      waitingSessions([info('a')], [], { a: status({ agent: false, state: 'needs-you' }) }),
    ).toEqual([]);
  });
});

describe('newlyWaiting and noLongerWaiting', () => {
  it('finds what started waiting and what stopped', () => {
    expect(newlyWaiting([], [fix])).toEqual([fix]);
    expect(newlyWaiting([fix], [fix, logo])).toEqual([logo]);
    expect(newlyWaiting([fix], [fix])).toEqual([]);
    expect(noLongerWaiting([fix, logo], [logo])).toEqual(['fix']);
    expect(noLongerWaiting([fix], [fix])).toEqual([]);
  });

  it('is not set off by the question being worded again', () => {
    expect(newlyWaiting([fix], [{ ...fix, says: 'Asks to run git push' }])).toEqual([]);
  });

  it('counts a session again when it goes from asking to failed', () => {
    const failed: Waiting = { ...fix, why: 'failed', says: 'API Error: 500' };
    expect(newlyWaiting([fix], [failed])).toEqual([failed]);
    expect(noLongerWaiting([fix], [failed])).toEqual(['fix']);
  });
});

describe('notificationWords', () => {
  it('gives the name, the group and what the row says', () => {
    expect(notificationWords(fix)).toEqual({
      title: 'Fix preset sync',
      subtitle: 'Backpack',
      body: 'Asks to run git push origin master',
    });
    expect(notificationWords(logo).subtitle).toBe('');
  });
});

const triage: Finished = { id: 'triage', name: 'Dependabot triage', group: 'Backpack', at: 500 };

describe('finishedSessions', () => {
  it('lists the agents that worked and are now done, and no others', () => {
    const sessions = [
      info('triage', { groupId: 'g' }),
      info('ready'),
      info('graph'),
      info('behind'),
      info('fix'),
      info('shell', { foreground: 'zsh' }),
    ];
    const statuses = {
      triage: status({ state: 'done', topic: 'Dependabot triage', workedAt: 100, since: 500 }),
      // Started and waiting for its first prompt: it has finished nothing.
      ready: status({ state: 'done' }),
      graph: status({ state: 'working', workedAt: 100 }),
      // Its turn is over, and something it started is still running.
      behind: status({ state: 'background', workedAt: 100 }),
      fix: status({ state: 'needs-you', workedAt: 100 }),
      shell: status({ agent: false, state: 'done', workedAt: 100 }),
    };
    expect(finishedSessions(sessions, [backpack], statuses)).toEqual([triage]);
  });
});

describe('newlyFinished and noLongerFinished', () => {
  it('finds what has finished and what has gone back to work', () => {
    expect(newlyFinished([], [triage])).toEqual([triage]);
    expect(newlyFinished([triage], [triage])).toEqual([]);
    expect(noLongerFinished([triage], [])).toEqual(['triage']);
    expect(noLongerFinished([triage], [triage])).toEqual([]);
  });

  it('is not set off by the session being named again', () => {
    expect(newlyFinished([triage], [{ ...triage, name: 'Triage' }])).toEqual([]);
  });

  it('counts a session again when it finishes another turn', () => {
    const again: Finished = { ...triage, at: 900 };
    expect(newlyFinished([triage], [again])).toEqual([again]);
    expect(noLongerFinished([triage], [again])).toEqual(['triage']);
  });
});

describe('finishedWords', () => {
  it('gives the name, the group and that it is done', () => {
    expect(finishedWords(triage)).toEqual({
      title: 'Dependabot triage',
      subtitle: 'Backpack',
      body: 'Done',
    });
    expect(finishedWords({ ...triage, group: null }).subtitle).toBe('');
  });
});
