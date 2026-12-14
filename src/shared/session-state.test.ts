import { describe, expect, it } from 'vitest';
import {
  activityFromTitle,
  hasLeftSomethingRunning,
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

describe('reduceStatus, with an agent that keeps a working line on screen and goes quiet', () => {
  const codexStarted: [number, SessionSignal] = [1000, { type: 'foreground', foreground: 'codex' }];
  const working: SessionSignal = { type: 'screen', asking: false, error: '', busy: true };
  const resting: SessionSignal = { type: 'screen', asking: false, error: '', busy: false };
  // A turn begins, and the screen is read as output pauses.
  const turn = run([codexStarted, [3000, { type: 'output' }], [3200, working]]);

  it('goes on working through a long silence while the line stands', () => {
    const waiting = run(
      [
        [10_000, { type: 'tick' }],
        [500_000, { type: 'tick' }],
      ],
      turn,
    );
    expect(waiting.state).toBe('working');
    // Since the turn began, so the row says how long it has been going.
    expect(waiting.since).toBe(3000);
  });

  it('is done once the line is gone and it is quiet', () => {
    const over = run(
      [
        [500_000, { type: 'output' }],
        [500_200, resting],
        [500_300, { type: 'tick' }],
        [503_000, { type: 'tick' }],
      ],
      turn,
    );
    expect(over.state).toBe('done');
    expect(over.since).toBe(503_000);
  });

  it('is working again the moment the line is back, without waiting for more output', () => {
    const done = run([[10_000, { type: 'tick' }]], run([codexStarted, [3000, { type: 'output' }]]));
    expect(done.state).toBe('done');
    expect(run([[20_000, working]], done).state).toBe('working');
  });

  it('leaves a question standing, and takes it back up when the turn goes on', () => {
    const asked = run([[4000, { type: 'notification', message: 'Approve npm pack?' }]], turn);
    expect(asked.state).toBe('needs-you');
    // The agent redraws around its question: still a question.
    expect(run([[4500, working]], { ...asked, busy: false }).state).toBe('needs-you');
    // You answer, and the turn goes on in silence.
    const answered = run(
      [
        [9000, { type: 'input' }],
        [9600, { type: 'output' }],
        [9800, working],
      ],
      asked,
    );
    expect(run([[60_000, { type: 'tick' }]], answered).state).toBe('working');
  });

  it('is working from the start when the line was on screen before the agent was noticed', () => {
    const noticed = run([
      [500, { type: 'output' }],
      [700, working],
      codexStarted,
      [9000, { type: 'tick' }],
    ]);
    expect(noticed.state).toBe('working');
  });

  it('forgets the line when the agent is gone', () => {
    const left = run([[9000, { type: 'foreground', foreground: 'zsh' }]], turn);
    expect(left.busy).toBe(false);
    expect(left.state).toBe('idle');
  });

  it('does not let the line overrule an agent that says what it is doing in its title', () => {
    const titled = run([
      agentStarted,
      [2000, { type: 'title', title: '✳ Graph view' }],
      [2500, working],
      [5000, { type: 'tick' }],
    ]);
    expect(titled.state).toBe('done');
  });
});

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
  const nothingOnScreen: SessionSignal = { type: 'screen', asking: false, error: '', busy: false };
  const promptOnScreen: SessionSignal = { type: 'screen', asking: true, error: '', busy: false };
  const errorOnScreen: SessionSignal = {
    type: 'screen',
    asking: false,
    error: 'API Error: 529',
    busy: false,
  };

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

const says = (activity: 'busy' | 'idle' | 'left-running' | null): SessionSignal => ({
  type: 'record',
  says: activity,
});

describe('reduceStatus, with an agent whose own record says what it is doing', () => {
  const nothingOnScreen: SessionSignal = { type: 'screen', asking: false, error: '', busy: false };
  const promptOnScreen: SessionSignal = { type: 'screen', asking: true, error: '', busy: false };
  const errorOnScreen: SessionSignal = {
    type: 'screen',
    asking: false,
    error: 'API Error',
    busy: false,
  };
  // A turn as Claude Code runs it: the record says busy while the spinner is up.
  const turnOver: Array<[number, SessionSignal]> = [
    agentStarted,
    [2000, { type: 'title', title: '◐ Fix the build' }],
    [2500, says('busy')],
    [3000, { type: 'title', title: '✳ Fix the build' }],
  ];
  const leftRunning = run([...turnOver, [3050, says('left-running')], [3100, nothingOnScreen]]);

  it('is in the background, not done, when the turn ends with a command still running', () => {
    expect(leftRunning).toMatchObject({ state: 'background', since: 3100 });
  });

  it('goes on saying working, not done, until the record is read again after the turn', () => {
    // The record is read every second and a half, so at first it is only out of date.
    const justOver = run([...turnOver, [3100, nothingOnScreen]]);
    expect(justOver.state).toBe('working');
    expect(run([[4400, says('idle')]], justOver)).toMatchObject({ state: 'done', since: 4400 });
    expect(run([[4400, says('left-running')]], justOver).state).toBe('background');
  });

  it('settles on the next tick when the record was read before the screen had its say', () => {
    const early = run([...turnOver, [3050, nothingOnScreen], [3300, says('idle')]]);
    expect(early.state).toBe('working');
    expect(run([[4000, { type: 'tick' }]], early).state).toBe('done');
  });

  it('is in the background when the record goes on saying busy, as with an agent it started', () => {
    const justOver = run([...turnOver, [3100, nothingOnScreen]]);
    expect(run([[5000, { type: 'tick' }]], justOver).state).toBe('working');
    const lasting = run([[6000, { type: 'tick' }]], justOver);
    expect(lasting).toMatchObject({ state: 'background', since: 6000 });
    expect(run([[90_000, says('idle')]], lasting)).toMatchObject({ state: 'done', since: 90_000 });
  });

  it('moves from done to in the background when the record says so later', () => {
    const done = run([...turnOver, [3100, nothingOnScreen], [4400, says('idle')]]);
    expect(done.state).toBe('done');
    expect(run([[9000, says('left-running')]], done)).toMatchObject({
      state: 'background',
      since: 9000,
    });
    // Busy alone, with the title still at rest, is believed after three seconds of it.
    const busyAgain = run([[9000, says('busy')]], done);
    expect(busyAgain.state).toBe('background');
  });

  it('is done once what was left running has ended', () => {
    expect(run([[60_000, says('idle')]], leftRunning)).toMatchObject({
      state: 'done',
      since: 60_000,
    });
  });

  it('is working again when the agent takes a turn to report, and done after it', () => {
    const reporting = run(
      [
        [60_000, { type: 'title', title: '◐ Fix the build' }],
        [60_500, says('busy')],
      ],
      leftRunning,
    );
    expect(reporting.state).toBe('working');
    const reported = run(
      [
        [65_000, { type: 'title', title: '✳ Fix the build' }],
        [65_100, nothingOnScreen],
        [66_200, says('idle')],
      ],
      reporting,
    );
    expect(reported.state).toBe('done');
  });

  it('says nothing while the agent is working, asking or failed', () => {
    const working = run([agentStarted, [2000, { type: 'title', title: '◐ Fix the build' }]]);
    expect(run([[2500, says('left-running')]], working).state).toBe('working');

    const asking = run([...turnOver, [3100, promptOnScreen]]);
    expect(run([[3200, says('left-running')]], asking).state).toBe('needs-you');
    expect(run([[9000, { type: 'tick' }]], asking).state).toBe('needs-you');

    const failed = run([...turnOver, [3100, errorOnScreen]]);
    expect(run([[3200, says('left-running')]], failed).state).toBe('failed');
  });

  it('does not hold back a question or an error while the record is out of date', () => {
    expect(run([...turnOver, [3100, promptOnScreen]]).state).toBe('needs-you');
    expect(run([...turnOver, [3100, errorOnScreen]]).state).toBe('failed');
  });

  it('puts a question before something left running', () => {
    expect(run([[5000, promptOnScreen]], leftRunning).state).toBe('needs-you');
    const asked = run(
      [[5000, { type: 'notification', message: 'Needs your permission' }]],
      leftRunning,
    );
    expect(asked.state).toBe('needs-you');
    // Answered with the command still running, it is in the background again.
    expect(run([[6000, { type: 'input' }]], asked).state).toBe('background');
  });

  it('knows a failed turn can have left a command running, so closing it can ask', () => {
    const failed = run([...turnOver, [3050, says('left-running')], [3100, errorOnScreen]]);
    expect(failed.state).toBe('failed');
    expect(hasLeftSomethingRunning(failed)).toBe(true);
    expect(hasLeftSomethingRunning(run([...turnOver, [3100, errorOnScreen]]))).toBe(false);
  });

  it('forgets the record when the agent is gone', () => {
    const gone = run(
      [
        [9000, { type: 'title', title: '' }],
        [9100, { type: 'foreground', foreground: 'zsh' }],
      ],
      leftRunning,
    );
    expect(gone).toMatchObject({ state: 'idle', agent: false, record: null });
    expect(hasLeftSomethingRunning(gone)).toBe(false);
  });

  it('is done at once for an agent that keeps no record, as before', () => {
    const noRecord = run([
      agentStarted,
      [2000, { type: 'title', title: '◐ Fix the build' }],
      [3000, { type: 'title', title: '✳ Fix the build' }],
      [3100, nothingOnScreen],
    ]);
    expect(noRecord).toMatchObject({ state: 'done', since: 3100 });
  });

  it('does not concern a plain shell', () => {
    const shell = run([
      [100, { type: 'foreground', foreground: 'zsh' }],
      [200, says('left-running')],
      [9000, { type: 'tick' }],
    ]);
    expect(shell.state).toBe('idle');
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
    // Antigravity is started as agy.
    expect(isAgentProgram('agy')).toBe(true);
  });
});
