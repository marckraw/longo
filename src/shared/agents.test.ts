import { describe, expect, it } from 'vitest';
import { agentOf, rowMark } from './agents.ts';

describe('which agent a program is', () => {
  it('knows the agents with a mark of their own, however the name is cased', () => {
    expect(agentOf('claude')).toBe('claude');
    expect(agentOf('Codex')).toBe('codex');
    expect(agentOf('gemini')).toBe('gemini');
    expect(agentOf('agy')).toBe('antigravity');
  });

  it('knows other agents as agents', () => {
    for (const program of ['opencode', 'aider', 'amp', 'goose']) {
      expect(agentOf(program)).toBe('other');
    }
  });

  it('takes anything else for no agent', () => {
    expect(agentOf('zsh')).toBeNull();
    expect(agentOf('node')).toBeNull();
    expect(agentOf('')).toBeNull();
  });
});

describe("what a row's marker stands for", () => {
  const shell = { shellName: 'zsh', foreground: 'zsh' };

  it('is the agent, by its own mark', () => {
    expect(rowMark({ ...shell, foreground: 'claude' }, true)).toEqual({
      kind: 'agent',
      agent: 'claude',
    });
  });

  it('is an agent with no mark when the status says agent and the program is not known', () => {
    expect(rowMark(shell, true)).toEqual({ kind: 'agent', agent: 'other' });
  });

  it('is a command while a program you ran is in front', () => {
    expect(rowMark({ ...shell, foreground: 'caffeinate' }, false)).toEqual({ kind: 'command' });
  });

  it('is a shell at its prompt', () => {
    expect(rowMark(shell, false)).toEqual({ kind: 'shell' });
    expect(rowMark({ ...shell, foreground: '' }, false)).toEqual({ kind: 'shell' });
  });
});
