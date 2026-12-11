import { describe, expect, it } from 'vitest';
import { conversationFrom, runningCopiesFolder, runningCopyFrom } from './claude-conversations.ts';

describe('runningCopiesFolder', () => {
  it('is in the home folder unless Claude Code was told to keep its files elsewhere', () => {
    expect(runningCopiesFolder({}, '/Users/me')).toBe('/Users/me/.claude/sessions');
    expect(runningCopiesFolder({ CLAUDE_CONFIG_DIR: '' }, '/Users/me')).toBe(
      '/Users/me/.claude/sessions',
    );
    expect(runningCopiesFolder({ CLAUDE_CONFIG_DIR: '/tmp/claude' }, '/Users/me')).toBe(
      '/tmp/claude/sessions',
    );
  });
});

const record = (status: unknown): string =>
  JSON.stringify({
    pid: 74_627,
    sessionId: '50cd4769-7121-4094-afe0-1ef04f3a6f40',
    kind: 'interactive',
    status,
    statusUpdatedAt: 1_796_994_560_361,
  });

describe('runningCopyFrom', () => {
  const conversation = '50cd4769-7121-4094-afe0-1ef04f3a6f40';

  it('reads what Claude Code 2.1 says it is doing', () => {
    expect(runningCopyFrom(record('busy'))).toEqual({ conversation, activity: 'busy' });
    expect(runningCopyFrom(record('idle'))).toEqual({ conversation, activity: 'idle' });
    // "shell": the turn is over, and a command it started in the background runs on.
    expect(runningCopyFrom(record('shell'))).toEqual({ conversation, activity: 'left-running' });
  });

  it('does not guess at a status it does not know, or a file with none', () => {
    expect(runningCopyFrom(record('something new'))).toEqual({ conversation, activity: null });
    expect(runningCopyFrom(`{"sessionId": "${conversation}"}`)).toEqual({
      conversation,
      activity: null,
    });
  });

  it('takes nothing from a file that is not what it expects', () => {
    // A status that is not text makes the whole file suspect.
    expect(runningCopyFrom(record(3))).toEqual({ conversation: null, activity: null });
    expect(runningCopyFrom('not json')).toEqual({ conversation: null, activity: null });
  });
});

describe('conversationFrom', () => {
  it('reads the conversation out of the file Claude Code really writes', () => {
    const file = JSON.stringify({
      pid: 76_019,
      sessionId: '50cd4769-7121-4094-afe0-1ef04f3a6f40',
      cwd: '/Users/me/Projects/longo',
      startedAt: 1_796_926_979_000,
      kind: 'interactive',
      entrypoint: 'cli',
      status: 'busy',
    });
    expect(conversationFrom(file)).toBe('50cd4769-7121-4094-afe0-1ef04f3a6f40');
  });

  it('finds none in a file that is not what it expects', () => {
    expect(conversationFrom('')).toBeNull();
    expect(conversationFrom('not json')).toBeNull();
    expect(conversationFrom('{"pid": 1}')).toBeNull();
    expect(conversationFrom('{"sessionId": 12}')).toBeNull();
  });

  it('will not pass on something that is not an id', () => {
    expect(conversationFrom('{"sessionId": "x; rm -rf ~"}')).toBeNull();
  });
});
