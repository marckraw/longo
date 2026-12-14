import { describe, expect, it } from 'vitest';
import {
  compareToolkits,
  countText,
  findInLandscape,
  findInToolkit,
  landscapeRows,
  removeServerCommand,
  toolkitAgentOf,
  toolkitSections,
} from './toolkit.ts';
import type { AgentToolkit, Server, Skill } from './toolkit.ts';

const skill = (name: string, more: Partial<Skill> = {}): Skill => ({
  name,
  place: 'folder',
  from: null,
  path: null,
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
  tools: 3,
  why: null,
  ...more,
});
const toolkit = (more: Partial<AgentToolkit> = {}): AgentToolkit => ({
  agent: 'claude',
  folder: '/work/shop',
  skills: [],
  servers: null,
  unreadable: [],
  partial: false,
  mayMiss: false,
  askedAt: 1,
  serversAskedAt: null,
  asking: false,
  askingServers: false,
  problem: null,
  serversProblem: null,
  ...more,
});
const set = (from: string, count: number, more: Partial<Skill> = {}): Array<Skill> =>
  Array.from({ length: count }, (_unused, at) =>
    skill(`${from}:${from}-${at}`, { from, place: 'account', ...more }),
  );

describe('toolkitAgentOf', () => {
  it('knows the three agents by the program they are started as', () => {
    expect(toolkitAgentOf('claude')).toBe('claude');
    expect(toolkitAgentOf('agy')).toBe('antigravity');
    expect(toolkitAgentOf('Codex')).toBe('codex');
    expect(toolkitAgentOf('zsh')).toBeNull();
  });
});

describe('countText', () => {
  it('leaves out what is not known instead of calling it none', () => {
    expect(countText(toolkit({ skills: null }))).toBe('');
    expect(countText(toolkit({ skills: [skill('deploy')] }))).toBe('1 skill');
  });

  it('counts the skills the agent is told about and the servers that are ready', () => {
    const skills = [skill('deploy'), skill('release', { onlyYou: true })];
    const servers = [server('db'), server('mail', { status: 'sign-in' })];
    expect(countText(toolkit({ skills, servers }))).toBe('1 skill, 1 server');
  });

  it('counts every server of an agent that does not say which are ready', () => {
    const servers = [server('db', { status: 'unknown' }), server('mail', { status: 'unknown' })];
    expect(countText(toolkit({ servers }))).toBe('0 skills, 2 servers');
  });
});

const everything = (): boolean => true;
const nothing = (): boolean => false;

describe('compareToolkits', () => {
  it('says nothing when a new conversation would get the same', () => {
    const given = [skill('deploy'), skill('computer-use')];
    expect(
      compareToolkits(given, [skill('deploy')], [skill('computer-use')], everything),
    ).toBeNull();
  });

  it('says what is gone, what is new, and how many a new conversation gets', () => {
    const given = [skill('deploy'), skill('old-one'), skill('computer-use')];
    const answer = [skill('deploy'), skill('fresh-one'), skill('second')];
    const change = compareToolkits(given, answer, [skill('computer-use')], nothing);
    expect(change?.gone.map(({ name }) => name)).toEqual(['old-one']);
    expect(change?.added.map(({ name }) => name)).toEqual(['fresh-one', 'second']);
    expect(change?.newCount).toBe(4);
  });

  it('does not call a skill gone that the answer may only have left out', () => {
    const given = [skill('deploy'), skill('computer-use')];
    expect(compareToolkits(given, [skill('deploy')], null, nothing)).toBeNull();
  });

  it('gives no number it cannot know', () => {
    const given = [skill('deploy'), skill('old-one'), skill('computer-use')];
    const change = compareToolkits(given, [skill('deploy')], null, (name) => name === 'old-one');
    expect(change?.gone.map(({ name }) => name)).toEqual(['old-one']);
    expect(change?.newCount).toBeNull();
  });

  it('does not count a skill only you can start as one the agent would be told about', () => {
    const answer = [skill('deploy'), skill('release', { onlyYou: true })];
    expect(compareToolkits([skill('deploy')], answer, [], everything)).toBeNull();
  });
});

describe('toolkitSections', () => {
  it('lists the nearest first and folds what came together', () => {
    const sections = toolkitSections(
      [...set('figma', 17), skill('deploy'), ...set('mail', 2)],
      [server('db')],
    );
    expect(sections.map(({ place }) => place)).toEqual(['folder', 'you', 'account']);
    expect(sections[2]).toMatchObject({ skills: 19, servers: 0 });
    expect(sections[2]?.rows.map((row) => row.kind)).toEqual(['fold', 'skill', 'skill']);
  });

  it('never folds the skills of the folder you are in', () => {
    const own = ['a', 'b', 'c', 'd', 'e'].map((name) => skill(name));
    expect(toolkitSections(own, [])[0]?.rows).toHaveLength(5);
  });
});

describe('findInToolkit', () => {
  it('finds by name and opens what was folded', () => {
    const found = findInToolkit(
      [...set('figma', 17), skill('deploy')],
      [server('figma')],
      'figma-1',
    );
    const rows = found.flatMap((section) => section.rows);
    expect(rows.every((row) => row.kind === 'skill')).toBe(true);
    expect(rows).toHaveLength(8);
  });

  it('does not find a skill by its description', () => {
    expect(findInToolkit([skill('deploy', { about: 'Ships a design' })], [], 'design')).toEqual([]);
  });
});

describe('the landscape', () => {
  const claude = toolkit({
    skills: [skill('deploy'), ...set('figma', 5)],
    servers: [server('db'), server('mail', { status: 'sign-in' })],
  });
  const codex = toolkit({
    agent: 'codex',
    skills: [skill('deploy'), ...set('templates', 4, { onlyYou: true })],
    servers: [server('db', { status: 'failed' })],
  });

  it('has a row for each place and a cell for each agent', () => {
    const rows = landscapeRows([claude, codex]);
    expect(rows.map(({ place }) => place)).toEqual(['folder', 'you', 'account']);
    expect(rows[1]?.cells[0]).toEqual({
      count: '2 servers',
      says: 'db',
      wants: 'mail needs signing in',
    });
    expect(rows[1]?.cells[1]?.wants).toBe('db did not start');
    expect(rows[2]?.cells[0]?.says).toBe('figma 5');
    expect(rows[2]?.cells[1]?.says).toBe('4 only you can start');
  });

  it('finds a skill once, however many agents have it', () => {
    expect(findInLandscape([claude, codex], 'depl')).toEqual([
      { kind: 'skill', name: 'deploy', from: 'This folder', has: ['yes', 'yes'] },
    ]);
    expect(findInLandscape([claude, codex], 'templates-1')[0]?.has).toEqual(['no', 'only-you']);
  });
});

describe('removeServerCommand', () => {
  it('names the scope the server was set up in', () => {
    expect(removeServerCommand('claude', server('db'))).toBe('claude mcp remove --scope user db');
    expect(removeServerCommand('claude', server('db', { place: 'folder' }))).toBe(
      'claude mcp remove --scope project db',
    );
    expect(removeServerCommand('codex', server("it's mine"))).toBe(
      String.raw`codex mcp remove 'it'\''s mine'`,
    );
  });

  it('offers none for what a plugin or an account brings', () => {
    expect(removeServerCommand('claude', server('Linear', { place: 'account' }))).toBeNull();
    expect(removeServerCommand('antigravity', server('viewer', { place: 'plugins' }))).toBeNull();
  });
});
