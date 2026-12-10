import { describe, expect, it } from 'vitest';
import {
  activityFromTitle,
  initialStatus,
  isAgentProgram,
  reduceStatus,
  screenAsks,
  topicFromTitle,
} from './session-state.ts';
import type { SessionSignal, SessionState, SessionStatus } from './session-state.ts';
import { finishedTurn, permissionPrompt, questionDialog } from './session-state.recordings.ts';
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

  it('needs you from the notification alone when the prompt is not recognised on screen', () => {
    const seen = replay(questionDialog);
    // The title says it stopped working at 4 s; nothing says why until 10 s.
    expect(statesBetween(seen, 4100, 9900)).toEqual(['done']);
    expect(statesBetween(seen, 10_001, 59_000)).toEqual(['needs-you']);
  });

  it('is done the moment a turn finishes, and a later redraw does not restart it', () => {
    const seen = replay(finishedTurn);
    expect(statesBetween(seen, 1200, 2700)).toEqual(['working']);
    expect(statesBetween(seen, 2800, 50_000)).toEqual(['done']);
    expect(seen.find(({ at }) => at > 40_000)?.status.since).toBeLessThan(3000);
  });
});

describe('reduceStatus, with an agent that says what it is doing in the title', () => {
  const working: Array<[number, SessionSignal]> = [
    agentStarted,
    [2000, { type: 'title', title: '◐ Fix the build' }],
  ];

  it('keeps working through a long silence', () => {
    expect(run([...working, [60_000, { type: 'tick' }]]).state).toBe('working');
  });

  it('stays in a prompt while you move around inside it, and leaves when it closes', () => {
    const asking = run([
      ...working,
      [3000, { type: 'title', title: '✳ Fix the build' }],
      [3100, { type: 'asking', asking: true }],
      [5000, { type: 'input' }],
    ]);
    expect(asking.state).toBe('needs-you');

    const answered = run([[6000, { type: 'title', title: '◑ Fix the build' }]], asking);
    expect(answered.state).toBe('working');

    const cancelled = run([[6000, { type: 'asking', asking: false }]], asking);
    expect(cancelled.state).toBe('done');
  });

  it('does not take a working agent whose output ends like a prompt for a question', () => {
    expect(run([...working, [3000, { type: 'asking', asking: true }]]).state).toBe('working');
  });

  it('is not asked anything by a notice that the agent is waiting for the next prompt', () => {
    const idle = run([
      ...working,
      [3000, { type: 'title', title: '✳ Fix the build' }],
      [63_000, { type: 'notification', message: 'Claude is waiting for your input' }],
    ]);
    expect(idle.state).toBe('done');
  });

  it('places an agent that was already working when it was noticed', () => {
    const noticedLate = run([
      [500, { type: 'title', title: '◐ Fix the build' }],
      [3000, { type: 'foreground', foreground: 'claude' }],
    ]);
    expect(noticedLate.state).toBe('working');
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

describe('screenAsks', () => {
  it('sees the footer of a prompt, whichever kind it is', () => {
    expect(screenAsks(['↑/↓ to navigate · enter to select · esc to cancel'])).toBe(true);
    expect(screenAsks(['Esc to cancel · Tab to amend · ctrl+e to explain'])).toBe(true);
    expect(screenAsks(['enter to confirm · esc to cancel', 'Yes, I trust this folder'])).toBe(true);
  });

  it('does not see one in an ordinary screen', () => {
    expect(screenAsks(['▸▸ auto mode on (shift+tab to cycle)', 'me@mac:~/code [███ 12%]'])).toBe(
      false,
    );
    expect(screenAsks(['esc to interrupt · ← for agents'])).toBe(false);
    expect(screenAsks([])).toBe(false);
  });

  it('only looks at the very bottom, so the words higher up in a reply do not count', () => {
    expect(screenAsks(['> ', '────', 'Press esc to cancel the prompt.'])).toBe(false);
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
