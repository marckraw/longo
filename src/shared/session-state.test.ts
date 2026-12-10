import { describe, expect, it } from 'vitest';
import { initialStatus, isAgentProgram, reduceStatus, topicFromTitle } from './session-state.ts';
import type { SessionSignal, SessionStatus } from './session-state.ts';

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
