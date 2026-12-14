// Turns a conversation's record into a toolkit: the skills and servers it was
// given, each with where it comes from, as well as that can be told.

import type { Answer, Place, Server, Skill } from '@shared/toolkit.ts';
import type { ClaudeRecord } from './claude-record.ts';
import { connectorName, placeByName, serverOfTool, toolPrefix } from './read-claude.ts';

export interface Origin {
  place: Place;
  from: string | null;
}

export interface GivenParts {
  record: ClaudeRecord;
  answer: Answer | null;
  /** The skills an answer leaves out, as learned from an earlier conversation */
  extra: ReadonlyArray<Skill>;
  /** The servers Claude Code brings itself, learned the same way */
  ownServers: ReadonlyArray<string>;
  /** Where a skill came from in any earlier answer */
  placeOf: (name: string) => Origin | null;
  /** True if the conversation began while the answer was the current one */
  fresh: boolean;
}

const BUILT_IN: Origin = { place: 'agent', from: null };
const NOT_KNOWN: Origin = { place: 'unplaced', from: null };

/** The skills a conversation was given. */
export function givenSkills(parts: GivenParts): Array<Skill> {
  const { record, answer, extra, placeOf, fresh } = parts;
  const told = (answer?.skills ?? []).filter((skill) => !skill.onlyYou);
  const answered = new Map(told.map((skill) => [skill.name, skill]));
  const learned = new Map(extra.map((skill) => [skill.name, skill]));
  return [...record.skills].map((name): Skill => {
    const known = answered.get(name);
    const about = record.about.get(name) ?? null;
    if (known) {
      return { ...known, about: known.about ?? about };
    }
    // In a conversation that began just now, a plain name the answer leaves out
    // is one Claude Code brings itself, such as ship-local.
    const own = fresh && !name.includes(':') ? BUILT_IN : null;
    const origin =
      placeByName(name, answer?.servers?.list ?? []) ??
      learned.get(name) ??
      placeOf(name) ??
      own ??
      NOT_KNOWN;
    const set = name.includes(':') ? name.slice(0, name.indexOf(':')) : null;
    return {
      name,
      place: origin.place,
      from: origin.from ?? set,
      path: null,
      about,
      tokens: null,
      onlyYou: false,
    };
  });
}

/** Tools that a server has only until you sign in to it. */
const SIGN_IN_TOOLS = new Set(['authenticate', 'complete_authentication']);

function stateFrom(tools: ReadonlySet<string>): Pick<Server, 'status' | 'tools'> {
  return [...tools].every((name) => SIGN_IN_TOOLS.has(name))
    ? { status: 'sign-in', tools: null }
    : { status: 'ready', tools: tools.size };
}

/** The tools of each server in a record, under the name those tools carry. */
function toolsByServer(record: ClaudeRecord): Map<string, Set<string>> {
  const servers = new Map<string, Set<string>>();
  for (const tool of record.tools) {
    const server = serverOfTool(tool);
    if (server !== null) {
      const tools = servers.get(server) ?? new Set();
      tools.add(tool.slice(`mcp__${server}__`.length));
      servers.set(server, tools);
    }
  }
  return servers;
}

/** The name a server's tools carry, from where it comes from. */
function prefixOf(server: Server): string {
  if (server.from === 'Connectors') {
    return toolPrefix(`claude.ai ${server.name}`);
  }
  return server.from === null
    ? toolPrefix(server.name)
    : toolPrefix(`plugin:${server.from}:${server.name}`);
}

/** A server that only the conversation knows of, from the name its tools carry. */
function serverFromPrefix(
  prefix: string,
  parts: Pick<GivenParts, 'answer' | 'ownServers' | 'fresh'>,
): Pick<Server, 'name' | 'place' | 'from'> {
  const connector = connectorName(prefix);
  if (connector !== null) {
    return { name: connector, place: 'account', from: 'Connectors' };
  }
  const plugin = /^plugin_(?<from>[^_]+)_(?<name>.+)$/.exec(prefix)?.groups;
  if (plugin) {
    const from = plugin['from'] ?? null;
    // A plugin your account brings also brought its skills, and those have been placed.
    const skill = parts.answer?.skills.find((candidate) => candidate.from === from);
    return { name: plugin['name'] ?? prefix, place: skill?.place ?? 'plugins', from };
  }
  // As with skills: what a conversation that began just now has and no settings name is Claude Code's own.
  const own = parts.fresh || parts.ownServers.includes(prefix);
  return { name: prefix, place: own ? 'agent' : 'unplaced', from: null };
}

/**
 * The servers a conversation has, and those that were found when they were
 * last checked but it does not have. A record only names the tools that are
 * loaded when needed. One that names none says nothing about servers, so then
 * the last check stands.
 */
export function givenServers(
  parts: Pick<GivenParts, 'record' | 'answer' | 'ownServers' | 'fresh'>,
): Array<Server> | null {
  const found = toolsByServer(parts.record);
  if (found.size === 0) {
    return parts.answer?.servers?.list ?? null;
  }
  const known = (parts.answer?.servers?.list ?? []).map((server): Server => {
    const prefix = prefixOf(server);
    const tools = found.get(prefix);
    if (!tools) {
      return server.status === 'ready' ? { ...server, status: 'absent', tools: null } : server;
    }
    found.delete(prefix);
    return { ...server, ...stateFrom(tools), why: null };
  });
  const others = [...found].map(([prefix, tools]): Server => ({
    ...serverFromPrefix(prefix, parts),
    ...stateFrom(tools),
    why: null,
  }));
  return [...known, ...others];
}
