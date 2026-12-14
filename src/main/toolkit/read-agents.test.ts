// The answers here have the shape the agents really gave in December 2026, with
// made-up names. When an agent starts to answer differently, the app refuses the
// answer; a recording of the new shape belongs here with the change that reads it.

import { describe, expect, it } from 'vitest';
import {
  antigravityServers,
  antigravitySkills,
  configuredServerNames,
} from './read-antigravity.ts';
import { claudeServers, placeByName, readClaudeAnswer } from './read-claude.ts';
import { codexServers, codexSkills, configuredServers } from './read-codex.ts';

const report = `## Context Usage

### Memory Files

| Type | Path | Tokens |
|------|------|--------|
| Project | /work/shop/CLAUDE.md | 16 |

### Skills

| Skill | Source | Tokens |
|-------|--------|--------|
| deploy | Project | ~80 |
| notes | User | ~1.2k |
| design-kit:frontend | Plugin (design-kit) | ~80 |
| figma:figma-use | claude.ai sync | ~190 |
| pdf | claude.ai sync | ~150 |
| anthropic-skills:deep-research | claude.ai sync | ~200 |
| init | Built-in | ~20 |
| odd | Somewhere new | ~20 |
`;
const init = {
  type: 'system',
  subtype: 'init',
  tools: ['Bash', 'mcp__claude_ai_Linear__get_issue', 'mcp__claude_ai_Linear__list', 'mcp__db__q'],
  skills: ['deploy', 'deep-research', 'anthropic-skills:pdf', 'anthropic-skills:deep-research'],
  mcp_servers: [
    { name: 'db', status: 'connected', source: 'user' },
    { name: 'shop', status: 'failed', source: 'project' },
    { name: 'claude.ai Linear', status: 'connected', source: 'claudeai' },
    { name: 'claude.ai Gmail', status: 'needs-auth', source: 'claudeai' },
    { name: 'claude.ai Slow', status: 'pending', source: 'claudeai' },
    { name: 'plugin:figma:figma', status: 'connected' },
    { name: 'off', status: 'disabled', source: 'user' },
  ],
  plugins: [{ name: 'figma', path: '/p/figma', source: 'figma@synced' }],
};
const answerWith = (result: string): string =>
  [JSON.stringify(init), JSON.stringify({ type: 'result', result })].join('\n');

describe("Claude's answer", () => {
  const answer = readClaudeAnswer(answerWith(report));

  it('gives every skill the model is told about, and where it comes from', () => {
    expect(answer.skills.map(({ name, place, from }) => [name, place, from])).toEqual([
      ['deploy', 'folder', null],
      ['notes', 'you', null],
      ['design-kit:frontend', 'plugins', 'design-kit'],
      ['figma:figma-use', 'account', 'figma'],
      ['anthropic-skills:pdf', 'account', 'anthropic-skills'],
      ['anthropic-skills:deep-research', 'account', 'anthropic-skills'],
      ['init', 'agent', null],
      ['odd', 'unplaced', null],
    ]);
    expect(answer.skills[1]?.tokens).toBe(1200);
  });

  it('gives its servers with their state, and leaves out one that is switched off', () => {
    expect(
      claudeServers(answer).map(({ name, place, status, tools }) => [name, place, status, tools]),
    ).toEqual([
      ['db', 'you', 'ready', 1],
      ['shop', 'folder', 'failed', null],
      ['Linear', 'account', 'ready', 2],
      ['Gmail', 'account', 'sign-in', null],
      ['Slow', 'account', 'no-answer', null],
      ['figma', 'account', 'ready', 0],
    ]);
  });

  it('is refused whole when it reads differently', () => {
    expect(() => readClaudeAnswer('')).toThrow(/reads differently/);
    expect(() => readClaudeAnswer(answerWith('## Context Usage'))).toThrow(/no list of skills/);
    const moved = report.replace('| Skill | Source | Tokens |', '| Skill | Tokens | Source |');
    expect(() => readClaudeAnswer(answerWith(moved))).toThrow(/reads differently/);
  });

  it('places a connector skill by its name', () => {
    expect(placeByName('claude_ai_Cloudflare:wrangler', [])).toEqual({
      place: 'account',
      from: 'Cloudflare',
    });
    expect(placeByName('gone-plugin:thing', [])).toBeNull();
    expect(placeByName('ship-local', [])).toBeNull();
  });
});

describe("Codex's answer", () => {
  const entry = { description: 'What it does', enabled: true, pluginId: null };
  const answer = {
    data: [
      {
        cwd: '/work/shop',
        skills: [
          {
            ...entry,
            name: 'deploy',
            path: '/work/shop/.agents/skills/deploy/SKILL.md',
            scope: 'repo' as const,
          },
          {
            ...entry,
            name: 'notes',
            path: '/me/.agents/skills/notes/SKILL.md',
            scope: 'user' as const,
          },
          {
            ...entry,
            name: 'pdf:pdf',
            path: '/p/pdf/SKILL.md',
            scope: 'user' as const,
            pluginId: 'pdf@openai-primary-runtime',
          },
          {
            ...entry,
            name: 'notion:plan',
            path: '/p/plan/SKILL.md',
            scope: 'user' as const,
            pluginId: 'notion@openai-curated-remote',
          },
          { ...entry, name: 'review-agent', path: '/c/review/SKILL.md', scope: 'system' as const },
          {
            ...entry,
            name: 'off',
            path: '/c/off/SKILL.md',
            scope: 'user' as const,
            enabled: false,
          },
        ],
        errors: [{ path: '/work/shop/.agents/skills/broken/SKILL.md', message: 'invalid YAML' }],
      },
    ],
  };

  it('places its skills, and marks those only you can start', () => {
    const { skills, unreadable } = codexSkills(answer, (path) => path.includes('/review/'));
    expect(skills.map(({ name, place, onlyYou }) => [name, place, onlyYou])).toEqual([
      ['deploy', 'folder', false],
      ['notes', 'you', false],
      ['pdf:pdf', 'plugins', false],
      ['notion:plan', 'account', false],
      ['review-agent', 'agent', true],
    ]);
    expect(unreadable).toEqual([
      { path: '/work/shop/.agents/skills/broken/SKILL.md', why: 'invalid YAML' },
    ]);
  });

  it('tells a server that did not start from one that wants you to sign in', () => {
    const servers = codexServers(
      [
        { name: 'db', authStatus: 'unsupported', tools: { query: {}, write: {} } },
        {
          name: 'mail',
          authStatus: 'notLoggedIn',
          toolsError: 'MCP startup failed: OAuth required',
        },
        {
          name: 'chat',
          authStatus: 'bearerToken',
          toolsError: 'MCP startup failed: CHAT_TOKEN is not set',
        },
        { name: 'codex_apps', authStatus: 'bearerToken', tools: { a: {} } },
      ],
      new Set(['db']),
      new Set(['mail', 'chat']),
    );
    expect(servers.map(({ name, place, status, why }) => [name, place, status, why])).toEqual([
      ['db', 'folder', 'ready', null],
      ['mail', 'you', 'sign-in', null],
      ['chat', 'you', 'failed', 'CHAT_TOKEN is not set'],
      ['codex_apps', 'account', 'ready', null],
    ]);
  });

  it('finds the servers a config.toml names', () => {
    const toml =
      '[mcp_servers.db]\nurl = "x"\n[mcp_servers.db.env]\nA = "1"\n[mcp_servers."my mail"]\n# [mcp_servers.no]';
    expect([...configuredServers(toml)]).toEqual(['db', 'my mail']);
  });
});

describe("Antigravity's answer", () => {
  const entry = { description: 'What it does\n', builtin: false, model_invocable: true };
  const skills = [
    { ...entry, name: 'swarm', path: '/me/.gemini/cli/builtin/swarm/SKILL.md', builtin: true },
    {
      ...entry,
      name: 'chemistry:rdkit',
      path: '/me/.gemini/config/plugins/chemistry/skills/rdkit/SKILL.md',
      plugin: 'chemistry',
    },
    { ...entry, name: 'deploy', path: '/me/work/shop/.agents/skills/deploy/SKILL.md' },
    { ...entry, name: 'notes', path: '/me/.agents/skills/notes/SKILL.md', model_invocable: false },
  ];
  const output = JSON.stringify({
    status: 'SUCCESS',
    command: { name: 'skills', data: { skills } },
  });

  it('places its skills', () => {
    const read = antigravitySkills(output, ['/me/work/shop'], '/me');
    expect(read.map(({ name, place, onlyYou }) => [name, place, onlyYou])).toEqual([
      ['swarm', 'agent', false],
      ['chemistry:rdkit', 'plugins', false],
      ['deploy', 'folder', false],
      ['notes', 'you', true],
    ]);
  });

  it('lists the servers its plugins bring, and does not guess their state', () => {
    const plugins = JSON.stringify([
      { name: 'linear', enabled: true, mcpServers: ['linear'] },
      { name: 'off', enabled: false, mcpServers: ['never'] },
      { name: 'chemistry', enabled: true, skills: ['rdkit'] },
    ]);
    const servers = antigravityServers(plugins, ['mine'], []);
    expect(servers.map(({ name, place, status }) => [name, place, status])).toEqual([
      ['mine', 'you', 'unknown'],
      ['linear', 'plugins', 'unknown'],
    ]);
  });

  it('reads an empty settings file as no servers', () => {
    expect(configuredServerNames('')).toEqual([]);
    expect(configuredServerNames('{"mcpServers":{"db":{}}}')).toEqual(['db']);
  });
});
