import { describe, expect, it } from 'vitest';
import {
  activityFromTitle,
  initialStatus,
  isAgentProgram,
  reduceStatus,
  STOPPED_MESSAGE,
  topicFromTitle,
} from './session-state.ts';
import type { SessionSignal, SessionState, SessionStatus } from './session-state.ts';
import {
  failedRequest,
  finishedTurn,
  permissionPrompt,
  questionDialog,
} from './session-state.recordings.ts';
import type { Recording } from './session-state.recordings.ts';

function run(signals: Array<[number, SessionSignal]>, from: SessionStatus = initialStatus(0)) {
  let status = from;
  for (const [at, signal] of signals) {
    status = reduceStatus(status, signal, at);
  }
  return status;
}

const agentStarted: [number, SessionSignal] = [1000, { type: 'foreground', foreground: 'claude' }];

describe('reduceStatus', () => {
  it('keeps a plain shell idle whatever it prints', () => {
    const status = run([
      [100, { type: 'foreground', foreground: 'zsh' }],
      [200, { type: 'output' }],
      [5000, { type: 'tick' }],
    ]);
    expect(status.state).toBe('idle');
    expect(status.agent).toBe(false);
  });

  it('marks an agent that has just started as done, meaning ready', () => {
    expect(run([agentStarted]).state).toBe('done');
  });

  it('is working while the agent prints, and done once it goes quiet', () => {
    const working = run([agentStarted, [3000, { type: 'output' }], [4000, { type: 'tick' }]]);
    expect(working.state).toBe('working');
    expect(working.since).toBe(3000);

    const done = run([[6000, { type: 'tick' }]], working);
    expect(done.state).toBe('done');
    expect(done.since).toBe(6000);
  });

  it('does not count the echo of your own typing as work', () => {
    const status = run([agentStarted, [3000, { type: 'input' }], [3100, { type: 'output' }]]);
    expect(status.state).toBe('done');
  });

  it('needs you on a notification, keeps its text, and clears when you type', () => {
    const asking = run([
      agentStarted,
      [3000, { type: 'output' }],
      [4000, { type: 'notification', message: ' Claude needs your permission to use Bash ' }],
      [4100, { type: 'output' }],
      [9000, { type: 'tick' }],
    ]);
    expect(asking.state).toBe('needs-you');
    expect(asking.message).toBe('Claude needs your permission to use Bash');

    const answered = run([[9500, { type: 'input' }]], asking);
    expect(answered.state).toBe('done');
    expect(answered.message).toBe('');
  });

  it('ignores notifications from a plain shell', () => {
    expect(run([[100, { type: 'notification', message: 'ding' }]]).state).toBe('idle');
  });

  it('takes the topic from the title and forgets it when the agent exits', () => {
    const titled = run([agentStarted, [1500, { type: 'title', title: '✳ Graph view' }]]);
    expect(titled.topic).toBe('Graph view');

    const exited = run([[9000, { type: 'foreground', foreground: 'zsh' }]], titled);
    expect(exited).toMatchObject({ state: 'idle', agent: false, topic: '' });
  });

  it('names an agent for the title it set before it was noticed, as one resuming does', () => {
    const resumed = run([
      [500, { type: 'title', title: '✳ Graph view' }],
      [3000, { type: 'foreground', foreground: 'claude' }],
    ]);
    expect(resumed).toMatchObject({ agent: true, topic: 'Graph view' });
  });

  it("does not take the shell's own title for an agent's topic", () => {
    const started = run([
      [500, { type: 'title', title: 'marckraw@mac: ~/Projects' }],
      [3000, { type: 'foreground', foreground: 'claude' }],
    ]);
    expect(started.topic).toBe('');

    // Nor a topic left behind by something that ran earlier.
    const later = run([
      [500, { type: 'title', title: '✳ An older task' }],
      [900, { type: 'title', title: 'marckraw@mac: ~/Projects' }],
      [3000, { type: 'foreground', foreground: 'claude' }],
    ]);
    expect(later.topic).toBe('');
  });
});

const TICK_MS = 1000;

/**
 * Plays a recording to an agent session, with the clock ticking once a second
 * as it does in the app, and returns the state after every signal and tick.
 */
function replay(recording: Recording): Array<{ at: number; status: SessionStatus }> {
  let status = reduceStatus(initialStatus(0), { type: 'foreground', foreground: 'claude' }, 0);
  const seen: Array<{ at: number; status: SessionStatus }> = [];
  let nextTick = TICK_MS;
  for (const [at, signal] of recording) {
    while (nextTick < at) {
      status = reduceStatus(status, { type: 'tick' }, nextTick);
      seen.push({ at: nextTick, status });
      nextTick += TICK_MS;
    }
    status = reduceStatus(status, signal, at);
    seen.push({ at, status });
  }
  return seen;
}

/** The states a replay was in between two moments, without repeats. */
function statesBetween(
  seen: Array<{ at: number; status: SessionStatus }>,
  from: number,
  to: number,
): Array<SessionState> {
  const states = seen.flatMap(({ at, status }) => (at >= from && at <= to ? [status.state] : []));
  return [...new Set(states)];
}

describe('reduceStatus, played what Claude Code really sent', () => {
  it('needs you for as long as a permission prompt is open, however much it redraws', () => {
    const seen = replay(permissionPrompt);
    // It works for the first two seconds, then the prompt opens at 2.7 s.
    expect(statesBetween(seen, 1200, 2500)).toEqual(['working']);
    // From then until Esc at 95 s a dot blinks twice a second. None of that is work.
    expect(statesBetween(seen, 3000, 95_000)).toEqual(['needs-you']);
    // The notification arrives six seconds in and names what is wanted.
    expect(seen.find(({ at }) => at > 9000)?.status.message).toBe('Claude needs your permission');
    // Esc closes the prompt.
    expect(seen.at(-1)?.status.state).toBe('done');
  });

  it('starts counting "needs you" from when the prompt opened, not from the notification', () => {
    const seen = replay(permissionPrompt);
    expect(seen.find(({ at }) => at > 9000)?.status.since).toBeLessThan(3000);
  });

  it('needs you while a question is open, before any notification says so', () => {
    const seen = replay(questionDialog);
    // The question opens at 4 s. The notification only comes at 10 s.
    expect(statesBetween(seen, 4200, 59_000)).toEqual(['needs-you']);
    expect(seen.at(-1)?.status.state).toBe('done');
  });

  it('is done the moment a turn finishes, and a later redraw does not restart it', () => {
    const seen = replay(finishedTurn);
    expect(statesBetween(seen, 1200, 2700)).toEqual(['working']);
    expect(statesBetween(seen, 3000, 50_000)).toEqual(['done']);
    expect(seen.find(({ at }) => at > 40_000)?.status.since).toBeLessThan(3000);
  });

  it('has failed when the request is refused, and says with what', () => {
    const seen = replay(failedRequest);
    expect(statesBetween(seen, 5000, 40_000)).toEqual(['failed']);
    expect(seen.find(({ at }) => at > 5000)?.status.message).toBe(
      'API Error: 400 Probe: this request was made to fail.',
    );
  });
});

describe('reduceStatus, with an agent that says what it is doing in the title', () => {
  const working: Array<[number, SessionSignal]> = [
    agentStarted,
    [2000, { type: 'title', title: '◐ Fix the build' }],
  ];
  const waiting: Array<[number, SessionSignal]> = [
    ...working,
    [3000, { type: 'title', title: '✳ Fix the build' }],
  ];
  const nothingOnScreen: SessionSignal = { type: 'screen', asking: false, error: '' };
  const promptOnScreen: SessionSignal = { type: 'screen', asking: true, error: '' };
  const errorOnScreen: SessionSignal = { type: 'screen', asking: false, error: 'API Error: 529' };

  it('keeps working through a long silence', () => {
    expect(run([...working, [60_000, { type: 'tick' }]]).state).toBe('working');
  });

  it('waits for the screen before saying what a stopped agent is waiting for', () => {
    expect(run(waiting).state).toBe('working');
    expect(run([...waiting, [3100, nothingOnScreen]])).toMatchObject({
      state: 'done',
      since: 3100,
    });
    expect(run([...waiting, [3100, promptOnScreen]]).state).toBe('needs-you');
    expect(run([...waiting, [3100, errorOnScreen]])).toMatchObject({
      state: 'failed',
      message: 'API Error: 529',
    });
  });

  it('is done after a second if the screen never says anything', () => {
    expect(run([...waiting, [3500, { type: 'tick' }]]).state).toBe('working');
    expect(run([...waiting, [4000, { type: 'tick' }]]).state).toBe('done');
  });

  it('stays in a prompt while you move around inside it, and leaves when it closes', () => {
    const asking = run([...waiting, [3100, promptOnScreen], [5000, { type: 'input' }]]);
    expect(asking.state).toBe('needs-you');

    const answered = run([[6000, { type: 'title', title: '◑ Fix the build' }]], asking);
    expect(answered.state).toBe('working');

    const cancelled = run([[6000, nothingOnScreen]], asking);
    expect(cancelled.state).toBe('done');
  });

  it('does not read the screen of a working agent', () => {
    expect(run([...working, [3000, promptOnScreen]]).state).toBe('working');
    expect(run([...working, [3000, errorOnScreen]]).state).toBe('working');
  });

  it('leaves a failure behind when the next turn starts, even one that fails the same way', () => {
    const failed = run([...waiting, [3100, errorOnScreen]]);
    const retried = run([[9000, { type: 'title', title: '◐ Fix the build' }]], failed);
    expect(retried).toMatchObject({ state: 'working', message: '', error: '' });

    const failedAgain = run(
      [
        [12_000, { type: 'title', title: '✳ Fix the build' }],
        [12_100, errorOnScreen],
      ],
      retried,
    );
    expect(failedAgain).toMatchObject({ state: 'failed', since: 12_100 });
  });

  it('needs you from a notification alone, when the prompt is one it cannot recognise', () => {
    const asked = run([
      ...waiting,
      [3100, nothingOnScreen],
      [9000, { type: 'notification', message: 'Claude needs your permission' }],
      [9100, nothingOnScreen],
    ]);
    expect(asked).toMatchObject({ state: 'needs-you', message: 'Claude needs your permission' });
    expect(run([[9500, { type: 'input' }]], asked).state).toBe('done');
  });

  it('is not asked anything by a notice that the agent is waiting for the next prompt', () => {
    const idle = run([
      ...waiting,
      [3100, nothingOnScreen],
      [63_000, { type: 'notification', message: 'Claude is waiting for your input' }],
    ]);
    expect(idle.state).toBe('done');
  });

  it('places an agent that was already working, or already asking, when it was noticed', () => {
    const noticedWorking = run([
      [500, { type: 'title', title: '◐ Fix the build' }],
      [3000, { type: 'foreground', foreground: 'claude' }],
    ]);
    expect(noticedWorking.state).toBe('working');

    const noticedAsking = run([
      [500, { type: 'title', title: '✳ Claude Code' }],
      [600, promptOnScreen],
      [3000, { type: 'foreground', foreground: 'claude' }],
    ]);
    expect(noticedAsking.state).toBe('needs-you');
  });
});

describe('reduceStatus, when an agent ends', () => {
  const working: Array<[number, SessionSignal]> = [
    agentStarted,
    [2000, { type: 'title', title: '◐ Fix the build' }],
  ];
  const backToShell: SessionSignal = { type: 'foreground', foreground: 'zsh' };

  it('has failed if it went in the middle of a turn, its spinner still showing', () => {
    const died = run([...working, [9000, backToShell]]);
    expect(died).toMatchObject({ state: 'failed', agent: false, message: STOPPED_MESSAGE });
  });

  it('has failed even though the shell put its own title up before the exit was noticed', () => {
    const died = run([
      ...working,
      [8900, { type: 'title', title: '~/Projects' }],
      [9000, backToShell],
    ]);
    expect(died).toMatchObject({ state: 'failed', agent: false, topic: '' });
  });

  it('is an idle shell again if it cleared its title first, as a clean exit does', () => {
    const left = run([...working, [8900, { type: 'title', title: '' }], [9000, backToShell]]);
    expect(left).toMatchObject({ state: 'idle', agent: false, message: '' });
  });

  it('stops saying it failed once you type at the shell', () => {
    const died = run([...working, [9000, backToShell]]);
    expect(run([[20_000, { type: 'input' }]], died)).toMatchObject({ state: 'idle', message: '' });
  });
});

describe('activityFromTitle', () => {
  it('reads a spinner as working and the resting star as waiting', () => {
    expect(activityFromTitle('◐ Touch probe.txt command')).toBe('working');
    expect(activityFromTitle('◑ Touch probe.txt command')).toBe('working');
    expect(activityFromTitle('⠂ Graph view')).toBe('working');
    expect(activityFromTitle('✳ Touch probe.txt command')).toBe('waiting');
  });

  it('says nothing for a title without a glyph, or with one it does not know', () => {
    expect(activityFromTitle('Claude Code')).toBeNull();
    expect(activityFromTitle('~/Projects')).toBeNull();
    expect(activityFromTitle('★ Starred')).toBeNull();
    expect(activityFromTitle('')).toBeNull();
  });
});

describe('topicFromTitle', () => {
  it('drops a leading status glyph', () => {
    expect(topicFromTitle('✳ Graph view')).toBe('Graph view');
    expect(topicFromTitle('⠐ Fix preset sync')).toBe('Fix preset sync');
  });

  it('leaves a plain title alone', () => {
    expect(topicFromTitle('  Dependabot triage ')).toBe('Dependabot triage');
  });
});

describe('isAgentProgram', () => {
  it('knows the common coding agents and ignores capitals', () => {
    expect(isAgentProgram('claude')).toBe(true);
    expect(isAgentProgram('Codex')).toBe(true);
    expect(isAgentProgram('zsh')).toBe(false);
  });
});
