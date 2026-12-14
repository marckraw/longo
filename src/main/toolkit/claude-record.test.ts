import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRecordReader, emptyRecord, readRecordLine } from './claude-record.ts';
import { givenServers, givenSkills } from './given.ts';

interface Told {
  type: string;
  names?: Array<string>;
  isInitial?: boolean;
  content?: string;
  addedNames?: Array<string>;
  removedNames?: Array<string>;
}
const attachment = (value: Told, more: { isSidechain?: boolean } = {}): string =>
  JSON.stringify({
    type: 'attachment',
    isSidechain: false,
    timestamp: '2026-12-11T12:52:10.000Z',
    attachment: value,
    ...more,
  });
const listing = (names: Array<string>, isInitial = true, content = ''): string =>
  attachment({ type: 'skill_listing', names, isInitial, content });
const tools = (addedNames: Array<string>, removedNames: Array<string> = []): string =>
  attachment({ type: 'deferred_tools_delta', addedNames, removedNames });
const compacted = JSON.stringify({ type: 'system', subtype: 'compact_boundary' });

const recordOf = (...lines: Array<string>) => {
  const record = emptyRecord();
  for (const line of lines) {
    readRecordLine(record, line);
  }
  return record;
};

describe('what a conversation was given', () => {
  it('adds up the lists, and starts over when the whole list is given again', () => {
    expect([...recordOf(listing(['a', 'b']), listing(['c'], false)).skills]).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect([...recordOf(listing(['a', 'b']), compacted, listing(['b'])).skills]).toEqual(['b']);
  });

  it('keeps the servers it still has', () => {
    const record = recordOf(
      tools(['Bash', 'mcp__db__query', 'mcp__mail__authenticate']),
      tools(['mcp__mail__send'], ['mcp__db__query', 'mcp__mail__authenticate']),
    );
    expect([...record.tools]).toEqual(['mcp__mail__send']);
    expect([...recordOf(tools(['mcp__db__query']), compacted).tools]).toEqual([]);
  });

  it('is not fooled by a line that only quotes a list, or by the list of an agent it started', () => {
    const quoted = JSON.stringify({ type: 'user', toolUseResult: listing(['fake']) });
    const printed = JSON.stringify({
      type: 'user',
      attachment: { type: 'skill_listing', names: ['fake'], isInitial: true },
    });
    const helper = attachment(
      { type: 'skill_listing', names: ['fake'], isInitial: true },
      { isSidechain: true },
    );
    expect(recordOf(listing(['real']), quoted, printed, helper, '{"skill_listing"').skills).toEqual(
      new Set(['real']),
    );
  });

  it('reads only what was added, and a line only once it is whole', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'longo-record-'));
    mkdirSync(join(folder, 'projects', '-work-shop'), { recursive: true });
    const file = join(folder, 'projects', '-work-shop', 'abc.jsonl');
    const reader = createRecordReader(folder);
    expect(await reader.read('abc')).toBeNull();

    writeFileSync(file, '{"type":"user","message":"zażółć"}\n');
    expect(await reader.read('abc')).toBeNull();
    const line = listing(['zażółć-gęślą', 'b']);
    appendFileSync(file, line.slice(0, 120));
    expect(await reader.read('abc')).toBeNull();
    appendFileSync(file, `${line.slice(120)}\n`);
    const [once, twice] = await Promise.all([reader.read('abc'), reader.read('abc')]);
    expect([...(once?.skills ?? [])]).toEqual(['zażółć-gęślą', 'b']);
    expect(twice?.givenAt).toBe(Date.parse('2026-12-11T12:52:10.000Z'));
  });
});

describe('placing what a conversation was given', () => {
  const answer = {
    agent: 'claude' as const,
    folder: '/work/shop',
    fingerprint: 'f',
    since: 0,
    askedAt: 0,
    partial: false,
    unreadable: [],
    skills: [
      {
        name: 'deploy',
        place: 'folder' as const,
        from: null,
        path: '/d',
        about: 'Ships',
        tokens: 80,
        onlyYou: false,
      },
    ],
    servers: {
      askedAt: 0,
      fingerprint: 'f',
      list: [
        {
          name: 'db',
          place: 'you' as const,
          from: null,
          status: 'ready' as const,
          tools: 9,
          why: null,
        },
        {
          name: 'Linear',
          place: 'account' as const,
          from: 'Connectors',
          status: 'ready' as const,
          tools: 5,
          why: null,
        },
        {
          name: 'linear',
          place: 'you' as const,
          from: null,
          status: 'sign-in' as const,
          tools: null,
          why: null,
        },
      ],
    },
  };
  const parts = { answer, extra: [], ownServers: [], placeOf: () => null, fresh: false };

  it('says it cannot tell where a skill is from instead of guessing', () => {
    const record = recordOf(
      listing(['deploy', 'claude_ai_Docs:write', 'removed-one', 'old:thing']),
    );
    expect(givenSkills({ ...parts, record }).map(({ place, from }) => [place, from])).toEqual([
      ['folder', null],
      ['account', 'Docs'],
      ['unplaced', null],
      ['unplaced', 'old'],
    ]);
  });

  it('keeps a connector and a server of yours with the same name apart', () => {
    const record = recordOf(
      tools([
        'mcp__claude_ai_Linear__get',
        'mcp__claude_ai_Linear__list',
        'mcp__linear__authenticate',
      ]),
    );
    expect(
      givenServers({ ...parts, record })?.map(({ name, status, tools: count }) => [
        name,
        status,
        count,
      ]),
    ).toEqual([
      ['db', 'absent', null],
      ['Linear', 'ready', 2],
      ['linear', 'sign-in', null],
    ]);
  });

  it('does not take a record that names no server as proof there is none', () => {
    const record = recordOf(listing(['deploy']), tools(['Bash']));
    expect(givenServers({ ...parts, record })).toBe(answer.servers.list);
    expect(givenServers({ ...parts, answer: null, record })).toBeNull();
  });
});
