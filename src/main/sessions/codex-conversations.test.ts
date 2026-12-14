import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  codexConversations,
  codexHome,
  namedConversation,
  readCodexThreads,
  threadFrom,
} from './codex-conversations.ts';
import type { CodexThread, RunningCodex } from './codex-conversations.ts';

const MIN = 60_000;
const NOON = new Date(2026, 11, 14, 12, 0).getTime();
const THERMOMETER = '01a2745d-e282-7491-aaf3-866685737a2e';
const LIST = '01a2747e-02cb-7ff3-995b-309780e76100';

/** What a test changes about the first line of a conversation file. */
interface MetaChange {
  originator?: string;
  source?: string | { subagent: { other: string } };
}

function meta(id: string, cwd: string, more: MetaChange = {}): string {
  return JSON.stringify({
    timestamp: '2026-12-14T11:00:00.000Z',
    type: 'session_meta',
    payload: { id, cwd, originator: 'codex-tui', source: 'vscode', ...more },
  });
}

function codex(changed: Partial<RunningCodex> = {}): RunningCodex {
  return { key: 'a', folder: '/Users/me/Projects', startedAt: NOON, named: null, ...changed };
}

function thread(id: string, updatedAt: number, folder = '/Users/me/Projects'): CodexThread {
  return { id, folder, updatedAt };
}

describe('where Codex keeps its files', () => {
  it('is ~/.codex unless CODEX_HOME says otherwise', () => {
    expect(codexHome({}, '/Users/me')).toBe('/Users/me/.codex');
    expect(codexHome({ CODEX_HOME: '/tmp/codex' }, '/Users/me')).toBe('/tmp/codex');
  });
});

describe('the conversation a command line names', () => {
  it('is the id after resume', () => {
    expect(namedConversation(`/opt/bin/codex resume ${THERMOMETER}`)).toBe(THERMOMETER);
    expect(namedConversation(`codex /tmp/fake.sh resume ${LIST} hello`)).toBe(LIST);
  });

  it('is nothing for a Codex started plain, or with its list', () => {
    expect(namedConversation('/opt/bin/codex')).toBeNull();
    expect(namedConversation('/opt/bin/codex resume')).toBeNull();
    expect(namedConversation('/opt/bin/codex resume --last')).toBeNull();
  });
});

describe('what a conversation file says', () => {
  it('gives the conversation and the folder it was started in', () => {
    expect(threadFrom(meta(LIST, '/Users/me/Projects'), 42)).toEqual({
      id: LIST,
      folder: '/Users/me/Projects',
      updatedAt: 42,
    });
  });

  it('is nothing for the desktop app, an agent of an agent, or a file that reads differently', () => {
    expect(threadFrom(meta(LIST, '/x', { originator: 'Codex Desktop' }), 1)).toBeNull();
    expect(
      threadFrom(meta(LIST, '/x', { source: { subagent: { other: 'guardian' } } }), 1),
    ).toBeNull();
    expect(threadFrom('{"type":"response_item"}', 1)).toBeNull();
    expect(threadFrom('not json', 1)).toBeNull();
    expect(threadFrom(meta('abc; rm -rf ~', '/x'), 1)).toBeNull();
  });
});

describe('which conversation a running Codex holds', () => {
  it('is the one in its folder written to most recently since it started', () => {
    const held = codexConversations(
      [codex()],
      [
        thread(LIST, NOON - 30 * MIN),
        thread(THERMOMETER, NOON + 5 * MIN),
        thread('99999999-0000-7000-8000-000000000000', NOON + 9 * MIN, '/Users/me/Other'),
      ],
    );
    expect(held.get('a')).toBe(THERMOMETER);
  });

  it('moves to a newer conversation started inside the same Codex', () => {
    const held = codexConversations(
      [codex()],
      [thread(THERMOMETER, NOON + 5 * MIN), thread(LIST, NOON + 20 * MIN)],
    );
    expect(held.get('a')).toBe(LIST);
  });

  it('is the one its command line names when none has been written to yet', () => {
    const named = codex({ named: THERMOMETER });
    expect(codexConversations([named], [thread(LIST, NOON - 30 * MIN)]).get('a')).toBe(THERMOMETER);
    expect(codexConversations([codex()], []).get('a')).toBeNull();
  });

  it('is not guessed when two Codexes share a folder', () => {
    const held = codexConversations(
      [codex({ key: 'a' }), codex({ key: 'b', named: LIST, startedAt: NOON + MIN })],
      [thread(THERMOMETER, NOON + 5 * MIN), thread(LIST, NOON + 6 * MIN)],
    );
    expect(held.get('a')).toBeNull();
    expect(held.get('b')).toBe(LIST);
  });

  it('keeps Codexes in different folders apart', () => {
    const held = codexConversations(
      [codex({ key: 'a' }), codex({ key: 'b', folder: '/Users/me/Other' })],
      [thread(THERMOMETER, NOON + 5 * MIN), thread(LIST, NOON + 6 * MIN, '/Users/me/Other')],
    );
    expect([held.get('a'), held.get('b')]).toEqual([THERMOMETER, LIST]);
  });
});

describe("reading Codex's files", () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'longo-codex-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  function rollout(day: string, id: string, cwd: string, updatedAt: number): void {
    const folder = join(home, 'sessions', '2026', '12', day);
    mkdirSync(folder, { recursive: true });
    const file = join(folder, `rollout-2026-12-${day}T10-00-00-${id}.jsonl`);
    writeFileSync(file, `${meta(id, cwd)}\n{"type":"response_item","payload":{}}\n`);
    utimesSync(file, updatedAt / 1000, updatedAt / 1000);
  }

  it('finds the conversations written to since a time, whatever day they began', async () => {
    rollout('11', THERMOMETER, '/Users/me/Projects', NOON + 5 * MIN);
    rollout('14', LIST, '/Users/me/Projects', NOON - 60 * MIN);
    writeFileSync(join(home, 'sessions', '2026', '12', '14', 'notes.txt'), 'not a conversation');
    expect(await readCodexThreads(NOON, home)).toEqual([
      { id: THERMOMETER, folder: '/Users/me/Projects', updatedAt: NOON + 5 * MIN },
    ]);
  });

  it('finds nothing where Codex has never run', async () => {
    expect(await readCodexThreads(NOON, join(home, 'nowhere'))).toEqual([]);
  });
});
