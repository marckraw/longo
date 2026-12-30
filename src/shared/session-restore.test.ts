import { describe, expect, it } from 'vitest';
import {
  claudeStart,
  codexResume,
  isConversationId,
  offeredNotice,
  restoreAction,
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
  touchedAt: 150,
  conversation: '50cd4769-7121-4094-afe0-1ef04f3a6f40',
  running: 'claude',
};
const shell: RestorableSession = {
  id: 'b',
  groupId: null,
  givenName: null,
  cwd: '/Users/me/Downloads',
  createdAt: 200,
  touchedAt: 200,
  conversation: null,
  running: null,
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

describe('what a restored session gets back', () => {
  const id = '50cd4769-7121-4094-afe0-1ef04f3a6f40';
  const codex = '01a2745d-e282-7491-aaf3-866685737a2e';
  const nothing = { conversation: null, running: null };

  it('runs Claude Code again with its conversation', () => {
    expect(restoreAction({ conversation: id, running: 'claude' }, true)).toEqual({
      run: `claude --resume ${id}`,
      offer: null,
    });
  });

  it('runs Codex again, with its conversation or with its own list', () => {
    expect(restoreAction({ conversation: null, running: codexResume(codex) }, true)).toEqual({
      run: `codex resume ${codex}`,
      offer: null,
    });
    expect(restoreAction({ conversation: null, running: codexResume(null) }, true)).toEqual({
      run: 'codex resume',
      offer: null,
    });
    expect(codexResume('abc; rm -rf ~')).toBe('codex resume');
  });

  it('starts an agent again with the options it had', () => {
    const started = 'claude --model opus --dangerously-skip-permissions fix the build';
    const resumed = `claude --resume ${id} --model opus --dangerously-skip-permissions`;
    expect(restoreAction({ conversation: id, running: started }, true).run).toBe(resumed);
    expect(restoreAction({ conversation: id, running: started }, false).offer).toBe(resumed);
    // The one after that restart finds the command the app typed, and keeps to it.
    expect(restoreAction({ conversation: id, running: resumed }, true).run).toBe(resumed);

    const kept = codexResume(codex, 'codex -m gpt-5.5 --search fix the build');
    expect(kept).toBe(`codex resume ${codex} -m gpt-5.5 --search`);
    expect(restoreAction({ conversation: null, running: kept }, true).run).toBe(kept);
    expect(codexResume(null, 'codex --search')).toBe('codex resume --search');
    expect(restoreAction({ conversation: null, running: 'codex resume --search' }, true).run).toBe(
      'codex resume --search',
    );
    expect(claudeStart(`${started} ${'x'.repeat(500)}`)).toBe(
      'claude --model opus --dangerously-skip-permissions',
    );
  });

  it('only offers an agent when agents are not to be resumed', () => {
    expect(restoreAction({ conversation: id, running: 'claude' }, false)).toEqual({
      run: null,
      offer: `claude --resume ${id}`,
    });
    expect(restoreAction({ conversation: null, running: 'codex resume' }, false)).toEqual({
      run: null,
      offer: 'codex resume',
    });
  });

  it('only ever offers any other program', () => {
    expect(restoreAction({ conversation: null, running: 'pnpm dev' }, true)).toEqual({
      run: null,
      offer: 'pnpm dev',
    });
    // Something that only looks like resuming Codex is not run either.
    expect(
      restoreAction({ conversation: null, running: 'codex resume x; rm -rf ~' }, true),
    ).toEqual({ run: null, offer: 'codex resume x; rm -rf ~' });
    expect(
      restoreAction({ conversation: null, running: `codex resume ${codex} --search; ls` }, true),
    ).toEqual({ run: null, offer: `codex resume ${codex} --search; ls` });
    expect(restoreAction({ conversation: null, running: 'claude' }, true)).toEqual({
      run: null,
      offer: 'claude',
    });
  });

  it('does nothing for an idle shell, or for a command that could not be typed safely', () => {
    expect(restoreAction(nothing, true)).toEqual({ run: null, offer: null });
    expect(restoreAction({ conversation: null, running: 'ls\nrm -rf ~' }, true)).toEqual({
      run: null,
      offer: null,
    });
  });

  it('puts stand-ins where the agents would be', () => {
    const programs = { claude: '/tmp/fake claude', codex: '/tmp/fake-codex.sh' };
    expect(restoreAction({ conversation: id, running: null }, true, programs).run).toBe(
      `'/tmp/fake claude' --resume ${id}`,
    );
    expect(
      restoreAction({ conversation: null, running: `codex resume ${codex}` }, true, programs).run,
    ).toBe(`/tmp/fake-codex.sh resume ${codex}`);
  });

  it('says what is waiting at the prompt, in a line that stays short', () => {
    expect(offeredNotice('pnpm dev')).toBe('It was running pnpm dev. Press Enter to run it again.');
    expect(offeredNotice(`node ${'x'.repeat(200)}`)).toHaveLength(
      'It was running . Press Enter to run it again.'.length + 80,
    );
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
    expect(resumeCommand(id, null, "/tmp/it's here/claude")).toBe(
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
