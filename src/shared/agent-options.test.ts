import { describe, expect, it } from 'vitest';
import { readAgentOptions } from './agent-options.ts';

const id = '50cd4769-7121-4094-afe0-1ef04f3a6f40';
const claude = (line: string): string => readAgentOptions('claude', line).options.join(' ');
const codex = (line: string): string => readAgentOptions('codex', line).options.join(' ');

describe('the options an agent was started with', () => {
  it('are kept, with their values', () => {
    expect(claude('claude --model opus --effort high --permission-mode plan')).toBe(
      '--model opus --effort high --permission-mode plan',
    );
    expect(claude('claude --dangerously-skip-permissions --model=sonnet')).toBe(
      '--dangerously-skip-permissions --model=sonnet',
    );
    expect(codex('codex -m gpt-5.5 -s workspace-write -a on-request --search')).toBe(
      '-m gpt-5.5 -s workspace-write -a on-request --search',
    );
    expect(codex('codex -c model_reasoning_effort=high --yolo')).toBe(
      '-c model_reasoning_effort=high --yolo',
    );
    expect(claude('claude')).toBe('');
  });

  it('are quoted where the shell would read them as something else, once', () => {
    expect(claude('claude --model opus[1m] --ide')).toBe("--model 'opus[1m]' --ide");
    // As the app itself wrote it.
    expect(claude("claude --model 'opus[1m]' --ide")).toBe("--model 'opus[1m]' --ide");
  });

  it('are never taken from a prompt', () => {
    expect(claude('claude --model opus never use --dangerously-skip-permissions here')).toBe(
      '--model opus',
    );
    expect(claude('claude --append-system-prompt say no to --dangerously-skip-permissions')).toBe(
      '',
    );
    expect(codex('codex explain --yolo')).toBe('');
    expect(readAgentOptions('codex', 'codex explain --yolo').whole).toBe(false);
  });

  it('do not include which conversation to start with', () => {
    expect(claude(`claude --resume ${id} --model opus`)).toBe('--model opus');
    expect(claude(`claude --continue --fork-session --model opus`)).toBe('--model opus');
    expect(claude(`claude --session-id ${id} --model opus`)).toBe('--model opus');
    expect(codex(`codex resume ${id} --model x`)).toBe('--model x');
    expect(codex(`codex resume --model x ${id} --search`)).toBe('--model x --search');
    expect(codex('codex resume --last --search')).toBe('--search');
  });

  it('are left out when their value is missing, or could do something in a shell', () => {
    expect(claude('claude --model')).toBe('');
    expect(claude('claude --model --ide')).toBe('');
    expect(claude('claude --model $(whoami)')).toBe('');
    expect(claude('claude --model=x;ls')).toBe('');
    expect(codex('codex -c a="b')).toBe('');
  });

  it('are only read from the agent itself', () => {
    expect(claude('node --model opus')).toBe('');
    expect(codex('claude --model opus')).toBe('');
    expect(readAgentOptions('claude', '')).toEqual({ options: [], whole: false });
  });
});
