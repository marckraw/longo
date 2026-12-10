import { describe, expect, it } from 'vitest';
import {
  isConversationId,
  restoredNotice,
  restorePlan,
  resumeCommand,
  savedAtWords,
} from './session-restore.ts';
import type { RestorableSession } from './session-restore.ts';

const home = '/Users/me';
const graph: RestorableSession = {
  id: 'a',
  groupId: 'brain',
  givenName: 'Graph view',
  cwd: '/Users/me/Projects/ef-brain',
  createdAt: 100,
  conversation: '50cd4769-7121-4094-afe0-1ef04f3a6f40',
};
const shell: RestorableSession = {
  id: 'b',
  groupId: null,
  givenName: null,
  cwd: '/Users/me/Downloads',
  createdAt: 200,
  conversation: null,
};
const everyFolder = (): boolean => true;

describe('restorePlan', () => {
  it('brings every session back as it was, oldest first', () => {
    expect(restorePlan([shell, graph], ['brain'], everyFolder, home)).toEqual([graph, shell]);
  });

  it('brings nothing back when nothing was saved', () => {
    expect(restorePlan([], ['brain'], everyFolder, home)).toEqual([]);
  });

  it('leaves a session ungrouped when its group has gone', () => {
    expect(restorePlan([graph], ['backpack'], everyFolder, home)).toEqual([
      { ...graph, groupId: null },
    ]);
  });

  it('starts a session in the home folder when its own folder has gone', () => {
    const gone = (folder: string): boolean => folder !== graph.cwd;
    expect(restorePlan([graph, shell], ['brain'], gone, home)).toEqual([
      { ...graph, cwd: home },
      shell,
    ]);
  });

  it('carries over nothing but what a session keeps', () => {
    const saved = { ...shell, screen: 'ls\r\n', screenSavedAt: 300 };
    expect(restorePlan([saved], [], everyFolder, home)).toEqual([shell]);
  });
});

describe('resumeCommand', () => {
  const id = '50cd4769-7121-4094-afe0-1ef04f3a6f40';

  it('resumes the conversation a session held', () => {
    expect(resumeCommand(id)).toBe(`claude --resume ${id}`);
  });

  it('has nothing to run for a session that held no agent', () => {
    expect(resumeCommand(null)).toBeNull();
  });

  it('will not type anything that is not an id', () => {
    expect(resumeCommand('abc; rm -rf ~')).toBeNull();
    expect(resumeCommand('$(whoami)-1234-5678')).toBeNull();
    expect(resumeCommand('')).toBeNull();
    expect(resumeCommand('-rf-1234-5678')).toBeNull();
    expect(isConversationId(id)).toBe(true);
  });

  it('quotes a stand-in for the agent, whatever its path', () => {
    expect(resumeCommand(id, "/tmp/it's here/claude")).toBe(
      String.raw`'/tmp/it'\''s here/claude' --resume ${id}`,
    );
  });
});

describe('savedAtWords', () => {
  it('says the day and the time, on the 24-hour clock', () => {
    expect(savedAtWords(new Date(2026, 11, 10, 20, 41).getTime())).toBe('10 Dec at 20:41');
    expect(savedAtWords(new Date(2027, 0, 3, 7, 5).getTime())).toBe('3 Jan at 07:05');
  });
});

describe('restoredNotice', () => {
  it('says when the screen above it was saved', () => {
    expect(restoredNotice(new Date(2026, 11, 10, 20, 41).getTime())).toBe(
      'Restored. Above is this session as it was on 10 Dec at 20:41.',
    );
  });
});
