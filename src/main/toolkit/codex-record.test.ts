import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { Answer, Server, Skill } from '@shared/toolkit.ts';
import { createCodexRecordReader, emptyCodexRecord, readCodexLine } from './codex-record.ts';
import type { CodexRecord } from './codex-record.ts';
import { codexChange, codexGivenServers, codexGivenSkills } from './given-codex.ts';

const AT = '2026-12-28T10:00:00.000Z';
const LATER = '2026-12-28T11:00:00.000Z';

/** Anything a record can hold */
type Json = z.infer<ReturnType<typeof z.json>>;
type Parts = Record<string, Json>;

const row = (type: string, payload: Json, timestamp = AT): string =>
  JSON.stringify({ timestamp, type, payload });

/** The list as Codex writes it, with the words around it */
const list = (...lines: Array<string>): string =>
  [
    '\n## Skills',
    'A skill is a set of local instructions. Each entry includes a name and a short path.',
    '### Skill roots',
    '- `r0` = `/work/shop/.agents/skills`',
    '### Available skills',
    ...lines,
    '',
  ].join('\n');
const named = (...names: Array<string>): string =>
  list(...names.map((name) => `- ${name}: (file: r0/${name}/SKILL.md)`));
const NO_SKILLS = { host_skills: { includeInstructions: true } };
const host = (body: string) => ({ host_skills: { body, includeInstructions: true } });

const whole = (state: Parts, timestamp = AT): string =>
  row('world_state', { full: true, state: { permissions: { mode: 'x' }, ...state } }, timestamp);
const change = (state: Parts, timestamp = LATER): string =>
  row('world_state', { full: false, state }, timestamp);
const compacted = row('compacted', {
  message: '',
  replacement_history: [{ type: 'message', text: named('quoted') }],
});

const read = (...lines: Array<string>) => {
  const record = emptyCodexRecord();
  const ignored: Array<string> = [];
  for (const line of lines) {
    readCodexLine(record, line, (why) => ignored.push(why));
  }
  return { record, ignored };
};
const skillsOf = (...lines: Array<string>): Array<string> | null => {
  const { record } = read(...lines);
  return record.givenAt === null ? null : [...record.skills];
};

describe('what a Codex conversation was given', () => {
  it('is the last whole list, with what changed since', () => {
    const first = whole(host(named('design', 'deploy')));
    expect(skillsOf(first)).toEqual(['design', 'deploy']);
    expect(read(first).record.givenAt).toBe(Date.parse(AT));

    const more = change({ host_skills: { body: named('design', 'deploy', 'returns') } });
    expect(skillsOf(first, more)).toEqual(['design', 'deploy', 'returns']);
    expect(read(first, more).record.givenAt).toBe(Date.parse(LATER));
    expect(skillsOf(first, more, compacted, whole(host(named('deploy'))))).toEqual(['deploy']);
  });

  it('can be no skills at all', () => {
    expect(skillsOf(whole(NO_SKILLS))).toEqual([]);
    const gone = change({ host_skills: { body: null } });
    expect(skillsOf(whole(host(named('design'))), gone)).toEqual([]);
  });

  it('reads each way Codex writes a skill down', () => {
    const { record } = read(
      whole(
        host(
          list(
            '- plain',
            '- design: How it looks: all of it. (file: /work/(new) shop/design/SKILL.md)',
            '- notes:write: (file: r1/write/SKILL.md)',
            '- short [r0]',
            '- told [r0]: What it does.',
            '- by-name: What it is for.',
            '### How to use skills',
            '- Discovery: The list above is the skills available.',
          ),
        ),
      ),
    );
    expect([...record.skills]).toEqual([
      'plain',
      'design',
      'notes:write',
      'short',
      'told',
      'by-name',
    ]);
    expect(Object.fromEntries(record.about)).toEqual({
      design: 'How it looks: all of it.',
      told: 'What it does.',
      'by-name': 'What it is for.',
    });
  });

  it('keeps the sets of tools it still has', () => {
    const first = whole({
      ...host(named('design')),
      tools: { mcp__chat: 'Talk', mcp__stock: 'Count' },
      top_level_tools: { tools: { functions: 'a1', mcp__till: 'b2', 'mcp__till.open': 'c3' } },
    });
    const { record } = read(first, change({ tools: { mcp__stock: null, mcp__mail: 'Write' } }));
    expect([...record.toolSets]).toEqual(['mcp__chat', 'mcp__mail', 'functions', 'mcp__till']);
    expect(record.everyToolSet).toBe(true);
    // That says nothing new about skills.
    expect(record.givenAt).toBe(Date.parse(AT));
    expect(read(first, change({ tools: null })).record.everyToolSet).toBe(false);
  });

  it('is not fooled by a message, a tool or a summary that quotes a list', () => {
    const told = whole(host(named('real')));
    const quotes = [
      row('response_item', { type: 'message', role: 'user', content: [{ text: named('fake') }] }),
      row('response_item', { type: 'message', role: 'developer', content: [{ text: named('a') }] }),
      row('response_item', { type: 'function_call_output', output: whole(host(named('fake'))) }),
      row('response_item', { type: 'world_state', full: true, state: host(named('fake')) }),
      '{"world_state"',
    ];
    expect(skillsOf(told, ...quotes)).toEqual(['real']);
    expect(skillsOf(...quotes, compacted)).toBeNull();
  });
});

describe('a record that reads differently', () => {
  const known = whole(host(named('design')));
  it.each([
    ['a list kept as entries', whole({ host_skills: { version: 1, entries: {} } })],
    ['words in place of a list', whole(host('\n## Host skills update\nThere are too many.\n'))],
    ['a line that is not a skill', whole(host(list('- design', 'and more')))],
    ['no word of skills, as before 0.155', whole({})],
    ['skills kept elsewhere', whole({ ...host(named('a')), cloud_skills: { body: 'x' } })],
    ['skills it is not told of', whole({ host_skills: { includeInstructions: false } })],
    ['another kind of line', row('world_state', { sections: [] })],
    ['a change that does not fit', change({ host_skills: { body: 7 } })],
  ])('is ignored with a word about it: %s', (_what, line) => {
    const later = change({ host_skills: { body: named('later') } });
    const { record, ignored } = read(known, line, later, later);
    expect(record.givenAt).toBeNull();
    expect(ignored).toHaveLength(1);
    // Once Codex writes the whole again, it is known again.
    expect(skillsOf(known, line, later, known)).toEqual(['design']);
  });

  it('is so after turns were taken back, unless it was told only once', () => {
    const back = row('event_msg', { type: 'thread_rolled_back', num_turns: 1 });
    expect(skillsOf(known, back)).toEqual(['design']);
    const more = change({ host_skills: { body: named('design', 'returns') } });
    expect(skillsOf(known, more, back)).toBeNull();
  });
});

describe('the file of a Codex conversation', () => {
  it('is found by its conversation, and only what was added is read', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'longo-codex-record-'));
    const day = join(folder, 'sessions', '2026', '12', '28');
    const ignored: Array<string> = [];
    const reader = createCodexRecordReader(folder, (why) => ignored.push(why));
    expect(await reader.read('abc')).toBeNull();

    mkdirSync(day, { recursive: true });
    const file = join(day, 'rollout-2026-12-28T10-00-00-abc.jsonl');
    writeFileSync(file, `${row('session_meta', { id: 'abc' })}\n`);
    expect(await reader.read('abc')).toBeNull();
    const line = whole(host(named('zażółć')));
    appendFileSync(file, line.slice(0, 90));
    expect(await reader.read('abc')).toBeNull();
    appendFileSync(file, `${line.slice(90)}\n`);
    expect([...((await reader.read('abc'))?.skills ?? [])]).toEqual(['zażółć']);
    appendFileSync(file, `${change({ host_skills: { body: named('b') } })}\n`);
    expect([...((await reader.read('abc'))?.skills ?? [])]).toEqual(['b']);
    expect(ignored).toEqual([]);
  });
});

const skill = (name: string, more: Partial<Skill> = {}): Skill => ({
  name,
  place: 'folder',
  from: null,
  path: `/${name}`,
  about: null,
  tokens: null,
  onlyYou: false,
  ...more,
});
const server = (name: string, more: Partial<Server> = {}): Server => ({
  name,
  place: 'you',
  from: null,
  status: 'ready',
  tools: 2,
  why: null,
  ...more,
});
const answerOf = (skills: Array<Skill>, servers: Array<Server> = []): Answer => ({
  agent: 'codex',
  folder: '/work/shop',
  fingerprint: 'f',
  since: 0,
  askedAt: 0,
  partial: false,
  unreadable: [],
  skills,
  servers: { askedAt: 0, fingerprint: 'f', list: servers },
});

const withSets = (tools: Array<string>, top?: Record<string, string>): CodexRecord => {
  const state = { ...NO_SKILLS, tools: Object.fromEntries(tools.map((name) => [name, ''])) };
  const line = top === undefined ? state : { ...state, top_level_tools: { tools: top } };
  return read(whole(line)).record;
};
const states = (record: CodexRecord, answer: Answer | null) =>
  codexGivenServers(record, answer)?.map(({ name, status, place }) => [name, status, place]);

describe('placing what a Codex conversation was given', () => {
  it('says it cannot tell where a skill is from instead of guessing', () => {
    const { record } = read(whole(host(named('design', 'old:notes'))));
    const given = codexGivenSkills(record, answerOf([skill('design')]));
    expect(given.map(({ name, place, from }) => [name, place, from])).toEqual([
      ['design', 'folder', null],
      ['old:notes', 'unplaced', 'old'],
    ]);
  });

  const answered = answerOf(
    [],
    [
      server('codex_apps', { place: 'account' }),
      server('tool-shed', { status: 'failed', tools: null, why: 'It was late' }),
      server('till'),
      server('quiet', { tools: 0 }),
      server('mail', { status: 'sign-in', tools: null }),
    ],
  );

  it('knows a server by the name its tools carry, and the apps of an account as one', () => {
    const sets = ['mcp__codex_apps__maps', 'mcp__codex_apps__news', 'mcp__tool_shed', 'mcp__new'];
    expect(states(withSets(sets, { functions: 'a' }), answered)).toEqual([
      ['codex_apps', 'ready', 'account'],
      ['tool-shed', 'ready', 'you'],
      ['till', 'absent', 'you'],
      ['quiet', 'ready', 'you'],
      ['mail', 'sign-in', 'you'],
      ['new', 'ready', 'unplaced'],
    ]);
    expect(states(withSets(sets), null)).toEqual([
      ['codex_apps', 'ready', 'account'],
      ['tool_shed', 'ready', 'unplaced'],
      ['new', 'ready', 'unplaced'],
    ]);
  });

  it('calls a server absent only when the record names every set of tools', () => {
    const sets = ['mcp__tool_shed'];
    const hand = { mcp__till: 'a', 'mcp__till.open': 'b' };
    expect(states(withSets(sets), answered)).toContainEqual(['till', 'ready', 'you']);
    expect(states(withSets(sets, {}), answered)).toContainEqual(['till', 'absent', 'you']);
    expect(states(withSets(sets, hand), answered)).toContainEqual(['till', 'ready', 'you']);
  });

  it('tells two servers apart from one whose name only begins the same', () => {
    const alike = answerOf([], [server('shop'), server('shop-floor'), server('shop.floor')]);
    const marked = ['mcp__shop_floor_0123456789ab', 'mcp__shop_floor_ba9876543210'];
    expect(states(withSets(marked, {}), alike)?.map(([, status]) => status)).toEqual([
      'absent',
      'ready',
      'ready',
    ]);
  });

  it('does not take a record that names no server as proof there is none', () => {
    expect(codexGivenServers(withSets(['goals'], {}), answered)).toBe(answered.servers?.list);
    expect(codexGivenServers(withSets([]), null)).toBeNull();
  });
});

describe('what has changed since', () => {
  const started = row('event_msg', { type: 'task_started', model_context_window: 50_000 });
  const many = Array.from({ length: 60 }, (_unused, at) => `skill-number-${at}`);
  const answer = answerOf([...many.slice(1), 'new'].map((name) => skill(name)));
  const compare = (...lines: Array<string>) => {
    const { record } = read(...lines);
    return codexChange(record, codexGivenSkills(record, answer), answer);
  };

  it('is what the answer has and the conversation does not, and the other way', () => {
    expect(compare(whole(host(named(...many))))).toMatchObject({
      newCount: 60,
      gone: [{ name: 'skill-number-0' }],
      added: [{ name: 'new' }],
    });
  });

  it('leaves out what is new when Codex may have cut its list short', () => {
    expect(compare(started, whole(host(named(...many))))).toMatchObject({
      newCount: null,
      gone: [{ name: 'skill-number-0' }],
      added: [],
    });
    expect(compare(started, whole(host(named(...many.slice(1)))))).toBeNull();
    // Nothing is left out of a list that still says what a skill is for.
    const about = list(...many.map((name) => `- ${name}: x (file: r0/${name}/SKILL.md)`));
    expect(compare(started, whole(host(about)))?.added).toHaveLength(1);
  });
});
