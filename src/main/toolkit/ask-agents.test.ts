// What is looked at on disk before and around asking: what a repository sets up
// without your approval, which folders you trust, and whether anything changed.

import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { claudeTrusts, repositoryServers } from './ask-agents.ts';
import { fingerprintOf } from './fingerprint.ts';
import { projectFolders, readSkillHeading, sharedFolders } from './folders.ts';
import { ask } from './run.ts';
import { findProgram, parseEnvironment } from './shell-env.ts';

let home = '';
let shop = '';
interface Json {
  [key: string]: string | number | boolean | Json | Array<string>;
}
const write = (path: string, content: string | Json): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
};
const places = () => ({
  home,
  claudeFolder: join(home, '.claude'),
  claudeStateFile: join(home, '.claude.json'),
});

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'longo-home-')));
  shop = join(home, 'work', 'shop');
  mkdirSync(join(shop, '.git'), { recursive: true });
});

const servers = () => repositoryServers({ folder: shop, ...places() });
const claude = () => fingerprintOf('claude', join(home, 'claude'), shop, places());
const asking = (script: string, giveUpMs = 5000) => ({
  program: '/bin/sh',
  args: ['-c', script],
  folder: home,
  env: process.env,
  giveUpMs,
});

describe('the servers a repository sets up', () => {
  beforeEach(() => {
    write(join(shop, '.mcp.json'), { mcpServers: { db: {}, mail: {}, odd: {} } });
  });

  it('are all kept off until you approve them', async () => {
    expect(await servers()).toEqual({ off: ['db', 'mail', 'odd'], waiting: ['db', 'mail', 'odd'] });
  });

  it('are on once approved, and one you refused is not waiting for you', async () => {
    write(join(home, '.claude.json'), {
      projects: { [shop]: { enabledMcpjsonServers: ['db'], disabledMcpjsonServers: ['mail'] } },
    });
    expect(await servers()).toEqual({ off: ['mail', 'odd'], waiting: ['odd'] });
  });

  it('cannot approve themselves', async () => {
    write(join(shop, '.claude', 'settings.json'), { enableAllProjectMcpServers: true });
    expect((await servers()).off).toHaveLength(3);
    write(join(shop, '.claude', 'settings.local.json'), { enableAllProjectMcpServers: true });
    expect((await servers()).off).toEqual([]);
  });
});

describe('trust', () => {
  it('covers the folders inside one you trust, and no others', async () => {
    const { claudeStateFile } = places();
    expect(await claudeTrusts(shop, claudeStateFile)).toBe(false);
    write(claudeStateFile, {
      projects: { [join(home, 'work')]: { hasTrustDialogAccepted: true } },
    });
    expect(await claudeTrusts(shop, claudeStateFile)).toBe(true);
    expect(await claudeTrusts(`${home}/work-other`, claudeStateFile)).toBe(false);
  });
});

describe('the fingerprint', () => {
  it('stays the same until something that matters changes', async () => {
    write(join(home, 'claude'), 'v1');
    write(join(home, '.claude.json'), { mcpServers: {}, projects: { [shop]: { lastCost: 1 } } });
    const first = await claude();
    expect(await claude()).toBe(first);
    // Claude Code writes to its state file all the time.
    write(join(home, '.claude.json'), { mcpServers: {}, projects: { [shop]: { lastCost: 2 } } });
    expect(await claude()).toBe(first);
  });

  it.each([
    ['a skill in the folder', () => write(join(shop, '.claude/skills/new/SKILL.md'), 'x')],
    ['a skill of yours', () => write(join(home, '.claude/skills/new/SKILL.md'), 'x')],
    ['a server of yours', () => write(join(home, '.claude.json'), { mcpServers: { db: {} } })],
    ['a server of the folder', () => write(join(shop, '.mcp.json'), { mcpServers: { db: {} } })],
    ['a plugin', () => write(join(home, '.claude/plugins/installed_plugins.json'), { a: 1 })],
    ['a setting', () => write(join(shop, '.claude/settings.local.json'), { a: 1 })],
    ['an update of the agent', () => write(join(home, 'claude'), 'v2 is longer')],
  ])('notices %s', async (_what, change) => {
    write(join(home, 'claude'), 'v1');
    const first = await claude();
    change();
    expect(await claude()).not.toBe(first);
  });

  it('notices a change in each of the other agents', async () => {
    for (const [agent, path] of [
      ['codex', join(home, '.codex/config.toml')],
      ['codex', join(shop, '.agents/skills/new/SKILL.md')],
      ['antigravity', join(home, '.gemini/config/config.json')],
      ['antigravity', join(home, '.gemini/config/plugins/chemistry/skills/rdkit/SKILL.md')],
    ] as const) {
      const before = await fingerprintOf(agent, '/none', shop, places());
      write(path, 'changed');
      expect(await fingerprintOf(agent, '/none', shop, places()), path).not.toBe(before);
    }
  });
});

describe('around a folder', () => {
  it('is the repository it is in, or the folder alone', () => {
    const inside = join(shop, 'app', 'web');
    expect(projectFolders(inside, home)).toEqual([inside, join(shop, 'app'), shop]);
    expect(projectFolders(join(home, 'notes'), home)).toEqual([join(home, 'notes')]);
  });

  it('does not take your home folder for one that brings anything', () => {
    expect(sharedFolders(home, home)).toEqual([]);
    expect(sharedFolders(shop, home)).toEqual([shop]);
  });

  it('reads the heading of a skill, however it is written', () => {
    expect(readSkillHeading('---\nname: a\ndescription: "Ships it: now"\n---\n')).toEqual({
      name: 'a',
      about: 'Ships it: now',
    });
    expect(readSkillHeading('---\ndescription: >-\n  Two\n  lines\nname: b\n---\n')).toEqual({
      name: 'b',
      about: 'Two lines',
    });
    expect(readSkillHeading('no heading')).toEqual({ name: null, about: null });
  });
});

describe("your shell's environment", () => {
  it('is read past whatever your setup files print', () => {
    expect(parseEnvironment('Welcome!\n__longo_env__PATH=/a:/b\0TOKEN=x=y\nz\0')).toEqual({
      PATH: '/a:/b',
      TOKEN: 'x=y\nz',
    });
  });

  it('finds a program the way a shell would', () => {
    write(join(home, 'bin', 'agy'), '#!/bin/sh\n');
    expect(findProgram('agy', { PATH: `/none:${home}/bin` })).toBeNull();
    chmodSync(join(home, 'bin', 'agy'), 0o755);
    expect(findProgram('agy', { PATH: `/none:${home}/bin` })).toBe(`${home}/bin/agy`);
  });
});

describe('asking a program', () => {
  it('gives what it printed, or the last thing it complained about', async () => {
    expect(await ask(asking('printf hello'))).toBe('hello');
    await expect(ask(asking('echo first >&2; echo "no such thing" >&2; exit 3'))).rejects.toThrow(
      'no such thing',
    );
  });

  it('gives up on one that never answers, and ends what it started', async () => {
    const pidFile = join(home, 'pid');
    await expect(ask(asking(`sleep 60 & echo $! > ${pidFile}; wait`, 300))).rejects.toThrow(
      /did not answer/,
    );
    const alive = await ask(
      asking(`sleep 0.1; kill -0 $(cat ${pidFile}) 2>/dev/null && printf yes || printf no`),
    );
    expect(alive).toBe('no');
    rmSync(pidFile);
  });
});
