// When agents are asked, and when they are left alone.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Server, Skill, ToolkitAgent, ToolkitLook } from '@shared/toolkit.ts';
import { emptyRecord } from './claude-record.ts';
import type { ClaudeRecord } from './claude-record.ts';
import { emptyCodexRecord } from './codex-record.ts';
import type { CodexRecord } from './codex-record.ts';
import { openKeptToolkits } from './kept-toolkits.ts';
import { createToolkits } from './toolkits.ts';
import type { Toolkits } from './toolkits.ts';

const FOLDER = '/work/shop';
const LOOK: ToolkitLook = { look: 'look', servers: false };
const KEPT: ToolkitLook = { look: 'kept', servers: false };
const DAY = 24 * 60 * 60 * 1000;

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
const db: Server = {
  name: 'db',
  place: 'you',
  from: null,
  status: 'ready',
  tools: 2,
  why: null,
};

/** A Mac whose agents answer what the test says, and count how often they are asked. */
async function makeMac(keptFile = join(mkdtempSync(join(tmpdir(), 'longo-kit-')), 'kept.json')) {
  const mac = {
    keptFile,
    now: 1_000_000,
    settings: 'first',
    installed: true,
    trusted: true,
    fails: false,
    partial: false,
    /** How long it takes to find out whether an agent has to be asked, in ms */
    lookTakes: 0,
    skills: [skill('deploy')],
    record: null as ClaudeRecord | null,
    codexRecord: null as CodexRecord | null,
    asked: [] as Array<string>,
    /** How many agents are being asked at this moment, and the most there ever were */
    busy: 0,
    most: 0,
  };
  const answering = async <Answer>(what: string, answer: () => Answer): Promise<Answer> => {
    mac.asked.push(what);
    mac.busy += 1;
    mac.most = Math.max(mac.most, mac.busy);
    await wait(2);
    mac.busy -= 1;
    if (mac.fails) {
      throw new Error('It was not in the mood');
    }
    return answer();
  };
  const kept = await openKeptToolkits(keptFile, () => undefined);
  let changes = 0;
  const toolkits = createToolkits({
    kept,
    records: { read: () => Promise.resolve(mac.record) },
    codexRecords: { read: () => Promise.resolve(mac.codexRecord) },
    now: () => mac.now,
    program: (agent) => Promise.resolve(mac.installed ? `/bin/${agent}` : null),
    forgetEnvironment: () => undefined,
    trusted: () => Promise.resolve(mac.trusted),
    fingerprint: async (agent, _program, folder) => {
      if (mac.lookTakes > 0) {
        await wait(mac.lookTakes);
      }
      return `${agent} ${folder} ${mac.settings}`;
    },
    askSkills: (agent) =>
      answering(`${agent} skills`, () => ({
        skills: mac.skills,
        unreadable: [],
        partial: mac.partial,
      })),
    askServers: (agent) => answering(`${agent} servers`, () => [db]),
    onChange: () => (changes += 1),
    warn: () => undefined,
  });
  return { mac, toolkits, kept, changes: () => changes };
}

const claude = (conversation: string | null = null, letIn = false) => ({
  id: 's1',
  agent: 'claude' as ToolkitAgent,
  folder: FOLDER,
  conversation,
  letIn,
});

/** Looks, and waits until nothing is being asked any more. */
async function settle(toolkits: Toolkits, how = LOOK, conversation: string | null = null) {
  let shown = await toolkits.session(claude(conversation), how);
  while (shown.toolkit.asking || shown.toolkit.askingServers) {
    await wait(1);
    shown = await toolkits.session(claude(conversation), KEPT);
  }
  return shown;
}

describe('when an agent is asked', () => {
  let made: Awaited<ReturnType<typeof makeMac>>;
  beforeEach(async () => {
    made = await makeMac();
  });

  it('answers at once, asks behind it, and says when there is something new', async () => {
    const { mac, toolkits, changes } = made;
    const first = await toolkits.session(claude(), LOOK);
    expect(first.toolkit).toMatchObject({ skills: null, asking: true });
    const later = await settle(toolkits, KEPT);
    expect(later.toolkit.skills?.map(({ name }) => name)).toEqual(['deploy']);
    expect(mac.asked).toEqual(['claude skills']);
    expect(changes()).toBe(1);
  });

  it('asks once, however often it is looked at, until the settings change', async () => {
    const { mac, toolkits } = made;
    await Promise.all(Array.from({ length: 20 }, () => toolkits.session(claude(), LOOK)));
    await settle(toolkits);
    await settle(toolkits);
    expect(mac.asked).toHaveLength(1);
    mac.settings = 'second';
    await settle(toolkits);
    expect(mac.asked).toHaveLength(2);
  });

  it('asks again when told to, and when the answer is a day old', async () => {
    const { mac, toolkits } = made;
    await settle(toolkits);
    await settle(toolkits, { look: 'force', servers: false });
    expect(mac.asked).toHaveLength(2);
    mac.now += DAY + 1;
    await settle(toolkits);
    expect(mac.asked).toHaveLength(3);
  });

  it('never asks about servers unless they are to be shown', async () => {
    const { mac, toolkits } = made;
    expect((await settle(toolkits)).toolkit.servers).toBeNull();
    expect(mac.asked).toEqual(['claude skills']);
    const shown = await settle(toolkits, { look: 'look', servers: true });
    expect(shown.toolkit.servers).toEqual([db]);
    await settle(toolkits, { look: 'look', servers: true });
    expect(mac.asked).toEqual(['claude skills', 'claude servers']);
  });

  it('asks one at a time', async () => {
    const { mac, toolkits } = made;
    const how: ToolkitLook = { look: 'look', servers: true };
    let shown = await toolkits.landscape(FOLDER, how);
    while (shown.agents.some((agent) => agent.asking || agent.askingServers)) {
      await wait(1);
      shown = await toolkits.landscape(FOLDER, KEPT);
    }
    expect(mac.most).toBe(1);
    expect(mac.asked).toHaveLength(6);
    // The quick questions come first.
    expect(mac.asked.slice(0, 3).every((what) => what.endsWith('skills'))).toBe(true);
  });

  it('keeps what it was told for the next time the app runs', async () => {
    await settle(made.toolkits);
    await made.kept.saved();
    const next = await makeMac(made.mac.keptFile);
    const shown = await next.toolkits.session(claude(), LOOK);
    expect(shown.toolkit.skills?.map(({ name }) => name)).toEqual(['deploy']);
    expect(next.mac.asked).toEqual([]);
  });
});

describe('the landscape while it is being looked at', () => {
  it('does not pass for asked before every agent has been', async () => {
    const { mac, toolkits } = await makeMac();
    await settle(toolkits);
    // Claude has answered. Whether the others have to be asked is still being found out.
    mac.lookTakes = 10;
    const looking = toolkits.landscape(FOLDER, LOOK);
    const meanwhile = await toolkits.landscape(FOLDER, KEPT);
    const waiting = meanwhile.agents.filter((agent) => agent.asking || agent.askedAt !== null);
    expect(waiting.map(({ agent }) => agent)).toEqual(['claude', 'codex', 'antigravity']);
    await looking;
  });
});

describe('when there is no answer', () => {
  it('says why, keeps the old one, and does not try over and over', async () => {
    const { mac, toolkits } = await makeMac();
    await settle(toolkits);
    mac.settings = 'second';
    mac.fails = true;
    const shown = await settle(toolkits);
    expect(shown.toolkit.problem).toEqual({ kind: 'failed', why: 'It was not in the mood' });
    expect(shown.toolkit.skills).toHaveLength(1);
    await settle(toolkits);
    expect(mac.asked).toHaveLength(2);

    mac.fails = false;
    const after = await settle(toolkits, { look: 'force', servers: false });
    expect(after.toolkit.problem).toBeNull();
  });

  it('does not ask in a folder you have not trusted, or an agent that is not there', async () => {
    const { mac, toolkits } = await makeMac();
    mac.trusted = false;
    expect((await settle(toolkits)).toolkit.problem?.kind).toBe('not-trusted');
    mac.installed = false;
    expect((await settle(toolkits)).toolkit.problem?.kind).toBe('not-installed');
    await settle(toolkits, { look: 'force', servers: true });
    expect(mac.asked).toEqual([]);

    mac.installed = true;
    mac.trusted = true;
    expect((await settle(toolkits)).toolkit.problem).toBeNull();
  });

  it('asks where the agent is already running, though no answer about trust was kept', async () => {
    // As in your home folder, where Claude Code asks every time and keeps no answer.
    const { mac, toolkits } = await makeMac();
    mac.trusted = false;
    await toolkits.session(claude('c1', true), LOOK);
    const shown = await settle(toolkits);
    expect(shown.toolkit.problem).toBeNull();
    expect(mac.asked).toEqual(['claude skills']);
    const landscape = await toolkits.landscape(FOLDER, KEPT);
    expect(landscape.agents[0]?.skills).toHaveLength(1);
  });

  it('does not let an answer that came too early replace a whole one', async () => {
    const { mac, toolkits } = await makeMac();
    mac.skills = [skill('deploy'), skill('from-your-account')];
    await settle(toolkits);
    mac.skills = [skill('deploy')];
    mac.partial = true;
    const shown = await settle(toolkits, { look: 'force', servers: false });
    expect(shown.toolkit.skills).toHaveLength(2);
  });
});

const recordOf = (givenAt: number, ...names: Array<string>): ClaudeRecord => ({
  ...emptyRecord(),
  givenAt,
  skills: new Set(names),
});

describe("a conversation's own record", () => {
  it('is what is shown, over the answer', async () => {
    const { mac, toolkits } = await makeMac();
    mac.record = recordOf(1, 'deploy', 'older');
    const shown = await settle(toolkits, LOOK, 'c1');
    expect(shown.givenAt).toBe(1);
    expect(shown.toolkit.skills?.map(({ name }) => name)).toEqual(['deploy', 'older']);
  });

  it('teaches longo what the answer leaves out, and only then is a skill called gone', async () => {
    const { mac, toolkits } = await makeMac();
    // A conversation from before longo asked. "older" may be one the answer leaves out.
    mac.record = recordOf(1, 'deploy', 'older', 'ship-local');
    const before = await settle(toolkits, LOOK, 'c1');
    expect(before.toolkit.mayMiss).toBe(true);
    expect(before.change).toBeNull();

    // One that began after: it shows that ship-local is, and older is not.
    mac.record = recordOf(mac.now + 5, 'deploy', 'ship-local');
    const fresh = await settle(toolkits, LOOK, 'c2');
    expect(fresh.change).toBeNull();
    expect(fresh.toolkit.skills?.find(({ name }) => name === 'ship-local')?.place).toBe('agent');

    mac.record = recordOf(1, 'deploy', 'older', 'ship-local');
    const after = await settle(toolkits, LOOK, 'c1');
    expect(after.toolkit.mayMiss).toBe(false);
    expect(after.change?.gone.map(({ name }) => name)).toEqual(['older']);
    expect(after.change?.newCount).toBe(2);
  });

  it('says what is new once the settings have changed', async () => {
    const { mac, toolkits } = await makeMac();
    await settle(toolkits);
    mac.record = recordOf(mac.now + 5, 'deploy');
    await settle(toolkits, LOOK, 'c1');
    mac.now += 1000;
    mac.settings = 'second';
    mac.skills = [skill('release')];
    const shown = await settle(toolkits, LOOK, 'c1');
    expect(shown.change?.gone.map(({ name }) => name)).toEqual(['deploy']);
    expect(shown.change?.added.map(({ name }) => name)).toEqual(['release']);
  });
});

const codex = (conversation: string | null = 'x1') => ({
  ...claude(conversation),
  agent: 'codex' as ToolkitAgent,
});

const codexRecordOf = (givenAt: number, ...names: Array<string>): CodexRecord => ({
  ...emptyCodexRecord(),
  givenAt,
  skills: new Set(names),
});

const settled = async (toolkits: Toolkits, conversation: string | null = 'x1') => {
  let shown = await toolkits.session(codex(conversation), LOOK);
  while (shown.toolkit.asking) {
    await wait(1);
    shown = await toolkits.session(codex(conversation), KEPT);
  }
  return shown;
};
describe("a Codex conversation's own record", () => {
  it('is what is shown, and says what a new conversation would get instead', async () => {
    const { mac, toolkits } = await makeMac();
    mac.codexRecord = codexRecordOf(1, 'deploy', 'older');
    const shown = await settled(toolkits);
    expect(shown.givenAt).toBe(1);
    expect(shown.toolkit.skills?.map(({ name }) => name)).toEqual(['deploy', 'older']);
    expect(shown.change).toMatchObject({ newCount: 1, gone: [{ name: 'older' }], added: [] });
  });

  it('is not compared with an answer that was already there when it was given', async () => {
    const { mac, toolkits } = await makeMac();
    // Codex's first turn can begin before your account has brought its skills.
    mac.skills = [skill('deploy'), skill('from-your-account')];
    mac.codexRecord = codexRecordOf(mac.now + 5, 'deploy');
    const shown = await settled(toolkits);
    expect(shown.toolkit.skills).toHaveLength(1);
    expect(shown.change).toBeNull();
  });

  it('is not compared with an answer that is not whole', async () => {
    const { mac, toolkits } = await makeMac();
    mac.partial = true;
    mac.codexRecord = codexRecordOf(1, 'deploy', 'from-your-account');
    expect((await settled(toolkits)).change).toBeNull();
  });

  it('leaves the answer standing when there is none, or the conversation is not known', async () => {
    const { mac, toolkits } = await makeMac();
    expect(await settled(toolkits)).toMatchObject({ givenAt: null, change: null });
    mac.codexRecord = codexRecordOf(1, 'older');
    const shown = await settled(toolkits, null);
    expect(shown.givenAt).toBeNull();
    expect(shown.toolkit.skills?.map(({ name }) => name)).toEqual(['deploy']);
  });

  it('teaches longo nothing about Claude', async () => {
    const { mac, toolkits, kept } = await makeMac();
    mac.codexRecord = codexRecordOf(mac.now + 5, 'deploy', 'other');
    await settled(toolkits);
    expect(kept.extra()).toBeNull();
  });
});
