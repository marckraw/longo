import { describe, expect, it } from 'vitest';
import { conversationFrom, runningCopiesFolder } from './claude-conversations.ts';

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

describe('conversationFrom', () => {
  it('reads the conversation out of the file Claude Code really writes', () => {
    const file = JSON.stringify({
      pid: 76_019,
      sessionId: '50cd4769-7121-4094-afe0-1ef04f3a6f40',
      cwd: '/Users/me/Projects/terminal-app',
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
