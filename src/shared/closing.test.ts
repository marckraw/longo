import { describe, expect, it } from 'vitest';
import { closeWarning } from './closing.ts';
import type { Running } from './closing.ts';
import { initialStatus } from './session-state.ts';
import type { SessionStatus } from './session-state.ts';

const shell = initialStatus(0);
const agent = (extra: Partial<SessionStatus>): SessionStatus => ({
  ...shell,
  agent: true,
  ...extra,
});
const running = (program: string | null): Running => ({
  program,
  cwd: '/Users/me/shop',
  home: '/Users/me',
});

describe('closeWarning', () => {
  it('says nothing about a shell at its prompt', () => {
    expect(closeWarning(shell, running(null))).toBeNull();
  });

  it('names a command that is still running, and its folder', () => {
    expect(closeWarning(shell, running('pnpm'))).toBe(
      'pnpm is still running in ~/shop. Closing the session stops it.',
    );
  });

  it('says nothing about an agent that has only just started', () => {
    expect(closeWarning(shell, running('claude'))).toBeNull();
  });

  it('says what an agent in the middle of a turn is doing', () => {
    expect(closeWarning(agent({ state: 'working' }), running(null))).toContain(
      'Its agent is still working.',
    );
    expect(closeWarning(agent({ state: 'needs-you' }), running(null))).toContain(
      'Its agent is waiting for your answer.',
    );
  });

  it('says what an agent left running after its turn, also after one that failed', () => {
    const left = 'something it started is still running';
    expect(closeWarning(agent({ state: 'background' }), running(null))).toContain(left);
    expect(
      closeWarning(agent({ state: 'failed', record: 'left-running' }), running(null)),
    ).toContain(left);
  });

  it('says nothing about an agent at rest', () => {
    for (const state of ['idle', 'done', 'failed'] as const) {
      expect(closeWarning(agent({ state }), running('claude'))).toBeNull();
    }
  });
});
