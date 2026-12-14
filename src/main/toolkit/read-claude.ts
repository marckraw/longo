// Reads what Claude Code answers about itself. Its /context command lists every
// skill the model is told about and where it comes from, without calling a
// model. Tied to how Claude Code works today (version 2.1, December 2026): an
// answer that reads differently is refused, never half understood.

import { z } from 'zod';
import type { Place, Server, Skill } from '@shared/toolkit.ts';

const initSchema = z.object({
  type: z.literal('system'),
  subtype: z.literal('init'),
  tools: z.array(z.string()),
  skills: z.array(z.string()),
  mcp_servers: z.array(
    z.object({ name: z.string(), status: z.string(), source: z.string().optional() }),
  ),
  plugins: z.array(z.object({ name: z.string(), path: z.string(), source: z.string().optional() })),
});
const resultSchema = z.object({ type: z.literal('result'), result: z.string() });

export interface ClaudePlugin {
  name: string;
  path: string;
  /** Where it was installed from, such as "synced" or "builtin" */
  source: string;
}

export interface ClaudeAnswer {
  /** The skills the model is told about */
  skills: Array<Skill>;
  /** Every skill it found, under its folder's name, told to the model or not */
  listed: Array<string>;
  servers: Array<{ name: string; status: string; source: string }>;
  /** How many tools each server has, by the name its tools carry */
  tools: Map<string, number>;
  plugins: Array<ClaudePlugin>;
}

const SKILLS_HEADING = '### Skills';
/** The set your account's own skills are filed under. The table sometimes leaves its name out. */
const ACCOUNT_SET = 'anthropic-skills';

interface Source {
  place: Place;
  plugin: string | null;
}

const SOURCES = new Map<string, Place>([
  ['Project', 'folder'],
  ['User', 'you'],
  ['claude.ai sync', 'account'],
  ['Built-in', 'agent'],
]);

function placeOfSource(source: string): Source {
  const plugin = /^Plugin \((?<name>.+)\)$/.exec(source)?.groups?.['name'] ?? null;
  return { place: plugin === null ? (SOURCES.get(source) ?? 'unplaced') : 'plugins', plugin };
}

/** "~80" or "~1.2k", as a number. */
function tokensFrom(text: string): number | null {
  const match = /^~?(?<count>[\d.]+)(?<thousand>k?)$/.exec(text.trim());
  if (!match?.groups) {
    return null;
  }
  return Math.round(Number(match.groups['count']) * (match.groups['thousand'] === 'k' ? 1000 : 1));
}

function skillsFrom(report: string, listed: ReadonlyArray<string>): Array<Skill> {
  const at = report.indexOf(SKILLS_HEADING);
  if (at === -1) {
    throw new Error('Its answer has no list of skills');
  }
  const rows: Array<Array<string>> = [];
  for (const line of report.slice(at + SKILLS_HEADING.length).split('\n')) {
    if (line.startsWith('#')) {
      break;
    }
    if (line.startsWith('|')) {
      rows.push(
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
    }
  }
  const [head, , ...body] = rows;
  if (head?.join(' ') !== 'Skill Source Tokens') {
    throw new Error('Its list of skills reads differently from how longo knows it');
  }
  return body.map(([name, source, tokens]): Skill => {
    if (name === undefined || source === undefined || tokens === undefined || name === '') {
      throw new Error('A line in its list of skills could not be read');
    }
    const { place, plugin } = placeOfSource(source);
    const full =
      place === 'account' && !name.includes(':') && listed.includes(`${ACCOUNT_SET}:${name}`)
        ? `${ACCOUNT_SET}:${name}`
        : name;
    const set = full.includes(':') ? full.slice(0, full.indexOf(':')) : null;
    return {
      name: full,
      place,
      from: plugin ?? (place === 'account' ? set : null),
      path: null,
      about: null,
      tokens: tokensFrom(tokens),
      onlyYou: false,
    };
  });
}

/** Reads the lines Claude Code prints in its stream-json format after /context. */
export function readClaudeAnswer(output: string): ClaudeAnswer {
  let init: z.infer<typeof initSchema> | null = null;
  let report: string | null = null;
  for (const line of output.split('\n')) {
    if (!line.startsWith('{')) {
      continue;
    }
    const value: unknown = JSON.parse(line);
    const asInit = initSchema.safeParse(value);
    if (asInit.success) {
      init = asInit.data;
    }
    const asResult = resultSchema.safeParse(value);
    if (asResult.success) {
      report = asResult.data.result;
    }
  }
  if (!init || report === null) {
    throw new Error('Its answer reads differently from how longo knows it');
  }
  const tools = new Map<string, number>();
  for (const tool of init.tools) {
    const server = serverOfTool(tool);
    if (server !== null) {
      tools.set(server, (tools.get(server) ?? 0) + 1);
    }
  }
  return {
    skills: skillsFrom(report, init.skills),
    listed: init.skills,
    servers: init.mcp_servers.map((server) => ({ ...server, source: server.source ?? '' })),
    tools,
    plugins: init.plugins.map((plugin) => ({ ...plugin, source: plugin.source ?? '' })),
  };
}

/** The server a tool belongs to, as tool names write it: "claude_ai_Linear" in "mcp__claude_ai_Linear__get_issue". */
export function serverOfTool(tool: string): string | null {
  return /^mcp__(?<server>.+?)__/.exec(tool)?.groups?.['server'] ?? null;
}

/** A server's name as its tools write it. */
export function toolPrefix(server: string): string {
  return server.replaceAll(/[^\w-]/g, '_');
}

const CONNECTOR = 'claude.ai ';
const CONNECTOR_PREFIX = 'claude_ai_';

/** A connector's own name from the one its tools or skills carry, or null if it is not a connector's. */
export function connectorName(prefix: string): string | null {
  return prefix.startsWith(CONNECTOR_PREFIX)
    ? prefix.slice(CONNECTOR_PREFIX.length).replaceAll('_', ' ')
    : null;
}

/** Where a plugin's things count as coming from. */
export function placeOfPlugin(plugin: Pick<ClaudePlugin, 'source'>): Place {
  if (plugin.source.endsWith('@builtin')) {
    return 'agent';
  }
  return plugin.source.endsWith('@synced') ? 'account' : 'plugins';
}

/** What a server's name and source say about it: what to call it, and where it is from. */
export function nameServer(
  name: string,
  source: string,
  plugins: ReadonlyArray<ClaudePlugin>,
): Pick<Server, 'name' | 'place' | 'from'> {
  if (name.startsWith(CONNECTOR)) {
    return { name: name.slice(CONNECTOR.length), place: 'account', from: 'Connectors' };
  }
  const [kind, pluginName, own] = name.split(':');
  if (kind === 'plugin' && pluginName !== undefined && own !== undefined) {
    const plugin = plugins.find((candidate) => candidate.name === pluginName);
    return { name: own, place: plugin ? placeOfPlugin(plugin) : 'plugins', from: pluginName };
  }
  const places = new Map<string, Place>([
    ['project', 'folder'],
    ['local', 'here'],
    ['user', 'you'],
  ]);
  return { name, place: places.get(source) ?? 'unplaced', from: null };
}

const STATUSES = new Map<string, Server['status']>([
  ['connected', 'ready'],
  ['needs-auth', 'sign-in'],
  ['failed', 'failed'],
  ['pending', 'no-answer'],
]);

/** The servers of an answer. One you switched off is not one the agent has. */
export function claudeServers(answer: ClaudeAnswer): Array<Server> {
  return answer.servers
    .filter((server) => server.status !== 'disabled')
    .map((server) => {
      const status = STATUSES.get(server.status) ?? 'unknown';
      return {
        ...nameServer(server.name, server.source, answer.plugins),
        status,
        tools: status === 'ready' ? (answer.tools.get(toolPrefix(server.name)) ?? 0) : null,
        why: null,
      };
    });
}

/** Where a skill that only a conversation listed comes from, as far as its name tells. */
export function placeByName(
  name: string,
  servers: ReadonlyArray<Server>,
): Pick<Skill, 'place' | 'from'> | null {
  if (!name.includes(':')) {
    return null;
  }
  const prefix = name.slice(0, name.indexOf(':'));
  const connector = connectorName(prefix);
  if (connector !== null) {
    return { place: 'account', from: connector };
  }
  const server = servers.find((candidate) => toolPrefix(candidate.name) === prefix);
  return server ? { place: server.place, from: server.name } : null;
}
