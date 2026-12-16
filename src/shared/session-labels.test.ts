import { describe, expect, it } from 'vitest';
import {
  duration,
  sessionDetail,
  sessionName,
  shortFolder,
  tidySessionName,
} from './session-labels.ts';
import { initialStatus } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';
import type { SessionInfo } from './types.ts';

const home = '/Users/me';
const shell: SessionInfo = {
  id: 's',
  groupId: null,
  givenName: null,
  shellName: 'zsh',
  foreground: 'zsh',
  cwd: '/Users/me/Downloads',
  createdAt: 0,
  touchedAt: 0,
  resumed: false,
  agentSays: null,
};
const agent = (extra: Partial<SessionStatus>): SessionStatus => ({
  ...initialStatus(0),
  agent: true,
  lastOutputAt: 1,
  ...extra,
});

describe('sessionName', () => {
  it('names a shell session for what it runs', () => {
    expect(sessionName(shell, initialStatus(0))).toBe('zsh');
    expect(sessionName({ ...shell, foreground: 'npm' }, initialStatus(0))).toBe('npm');
  });

  it('names an agent session for its topic, or the agent until it has one', () => {
    const info = { ...shell, foreground: 'claude' };
    expect(sessionName(info, agent({ topic: 'Graph view' }))).toBe('Graph view');
    expect(sessionName(info, agent({}))).toBe('claude');
  });

  it('keeps a name you gave it, whatever the session goes on to do', () => {
    const named = { ...shell, givenName: 'Backpack release' };
    expect(sessionName(named, initialStatus(0))).toBe('Backpack release');
    expect(sessionName({ ...named, foreground: 'claude' }, agent({ topic: 'Graph view' }))).toBe(
      'Backpack release',
    );
  });
});

describe('tidySessionName', () => {
  it('trims a name and closes up the spaces inside it', () => {
    expect(tidySessionName('  Backpack   release ')).toBe('Backpack release');
  });

  it('is null when nothing is left, which means: name it automatically', () => {
    expect(tidySessionName('')).toBeNull();
    expect(tidySessionName('   ')).toBeNull();
  });

  it('cuts a name that is too long', () => {
    expect(tidySessionName('x'.repeat(200))).toHaveLength(60);
  });
});

describe('sessionDetail', () => {
  it('says where a shell is and whether it is busy', () => {
    expect(sessionDetail(shell, initialStatus(0), 0, home)).toBe('Idle in ~/Downloads');
    expect(sessionDetail({ ...shell, foreground: 'npm' }, initialStatus(0), 0, home)).toBe(
      'Running in ~/Downloads',
    );
    // Once you have named the session, the name no longer says what runs in it.
    expect(
      sessionDetail(
        { ...shell, foreground: 'caffeinate', givenName: 'Keep the Mac awake' },
        initialStatus(0),
        0,
        home,
      ),
    ).toBe('Running caffeinate in ~/Downloads');
    expect(
      sessionDetail({ ...shell, givenName: 'Keep the Mac awake' }, initialStatus(0), 0, home),
    ).toBe('Idle in ~/Downloads');
  });

  it('describes each agent state', () => {
    const info = { ...shell, foreground: 'claude' };
    expect(sessionDetail(info, agent({ state: 'working', since: 0 }), 120_000, home)).toBe(
      'Working, 2 min',
    );
    expect(sessionDetail(info, agent({ state: 'done', since: 0 }), 720_000, home)).toBe(
      'Done 12 min ago',
    );
    expect(sessionDetail(info, agent({ state: 'failed', since: 0 }), 240_000, home)).toBe(
      'Stopped 4 min ago',
    );
    expect(sessionDetail(info, agent({ state: 'done', lastOutputAt: 0 }), 0, home)).toBe(
      'Ready in ~/Downloads',
    );
  });

  it('does not call a turn done while a command it started is still running', () => {
    const info = { ...shell, foreground: 'claude' };
    const running = agent({ state: 'background', since: 0, record: 'left-running' });
    expect(sessionDetail(info, running, 40_000, home)).toBe('Running in the background, 40 s');
    // One the app started again that then left a command running has worked since.
    expect(sessionDetail({ ...info, resumed: true }, running, 40_000, home)).toBe(
      'Running in the background, 40 s',
    );
  });

  it('says an agent the app started again has resumed, until its next turn', () => {
    const resumed = { ...shell, foreground: 'claude', resumed: true };
    const waiting = agent({ state: 'done', since: 0, lastOutputAt: 5 });
    expect(sessionDetail(resumed, waiting, 18_000, home)).toBe('Resumed in ~/Downloads');
    // Once it has worked, it is an agent like any other.
    expect(sessionDetail(resumed, { ...waiting, workedAt: 20_000 }, 60_000, home)).toBe(
      'Done 1 min ago',
    );
    expect(
      sessionDetail(resumed, agent({ state: 'working', since: 0, workedAt: 1 }), 120_000, home),
    ).toBe('Working, 2 min');
  });

  it('shows what the agent is asking, or says it is waiting', () => {
    const info = { ...shell, foreground: 'claude' };
    const asking = agent({ state: 'needs-you', message: 'Asks to run git push origin master' });
    expect(sessionDetail(info, asking, 0, home)).toBe('Asks to run git push origin master');
    expect(sessionDetail(info, agent({ state: 'needs-you' }), 0, home)).toBe(
      'Waiting for your answer',
    );
  });
});

describe('duration and shortFolder', () => {
  it('rounds to seconds, minutes, then hours', () => {
    expect([duration(40_000), duration(90_000), duration(7_200_000)]).toEqual([
      '40 s',
      '2 min',
      '2 h',
    ]);
  });

  it('writes the home folder as ~', () => {
    expect(shortFolder('/Users/me', home)).toBe('~');
    expect(shortFolder('/Users/me/Projects/app', home)).toBe('~/Projects/app');
    expect(shortFolder('/etc', home)).toBe('/etc');
  });
});
