// The toolkit: the skills and MCP servers an agent has. These are the rules for
// counting them, grouping them, finding one, and telling what has changed.
// Pure, so they can be tested without an agent or a window.

import type { z } from 'zod';
import { matchText } from './jump.ts';
import type {
  agentToolkitSchema,
  answerSchema,
  landscapeSchema,
  placeSchema,
  problemSchema,
  serverSchema,
  sessionToolkitSchema,
  skillSchema,
  toolkitAgentSchema,
  toolkitChangeSchema,
  toolkitLookSchema,
} from './toolkit-schemas.ts';

export type ToolkitAgent = z.infer<typeof toolkitAgentSchema>;
export type Place = z.infer<typeof placeSchema>;
export type Skill = z.infer<typeof skillSchema>;
export type Server = z.infer<typeof serverSchema>;
export type Answer = z.infer<typeof answerSchema>;
export type ToolkitProblem = z.infer<typeof problemSchema>;
export type AgentToolkit = z.infer<typeof agentToolkitSchema>;
export type ToolkitChange = z.infer<typeof toolkitChangeSchema>;
export type SessionToolkit = z.infer<typeof sessionToolkitSchema>;
export type Landscape = z.infer<typeof landscapeSchema>;
export type ToolkitLook = z.infer<typeof toolkitLookSchema>;

export const TOOLKIT_AGENTS: ReadonlyArray<ToolkitAgent> = ['claude', 'codex', 'antigravity'];

export const AGENT_NAMES: Record<ToolkitAgent, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

/** The program each agent is started as. */
export const AGENT_COMMANDS: Record<ToolkitAgent, string> = {
  claude: 'claude',
  codex: 'codex',
  antigravity: 'agy',
};

/** The agent a foreground program is, or null if it is none whose toolkit can be told. */
export function toolkitAgentOf(foreground: string): ToolkitAgent | null {
  const program = foreground.toLocaleLowerCase();
  return TOOLKIT_AGENTS.find((agent) => AGENT_COMMANDS[agent] === program) ?? null;
}

/** Nearest first: the order every list is in. */
export const PLACES: ReadonlyArray<Place> = [
  'folder',
  'here',
  'you',
  'plugins',
  'account',
  'agent',
  'unplaced',
];

const ACCOUNTS: Record<ToolkitAgent, string> = {
  claude: 'Your claude.ai account',
  codex: 'Your ChatGPT account',
  antigravity: 'Your Google account',
};

export function placeName(place: Place, agent: ToolkitAgent): string {
  switch (place) {
    case 'folder':
      return 'This folder';
    case 'here':
      return 'Only you, in this folder';
    case 'you':
      return 'You, in every folder';
    case 'plugins':
      return 'Plugins';
    case 'account':
      return ACCOUNTS[agent];
    case 'agent':
      return `${agent === 'claude' ? 'Claude Code' : AGENT_NAMES[agent]} itself`;
    case 'unplaced':
      return 'From somewhere longo cannot tell';
  }
}

/** A skill's name without what it came with: "figma-use" for "figma:figma-use". */
export function bareName(name: string): string {
  return name.slice(name.lastIndexOf(':') + 1);
}

/** The skills the agent is told about. Those only you can start are not counted. */
export function toldSkills(skills: ReadonlyArray<Skill>): Array<Skill> {
  return skills.filter((skill) => !skill.onlyYou);
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "85 skills, 11 servers". What is not known yet is left out, never shown as none. */
export function countText(toolkit: AgentToolkit): string {
  const parts: Array<string> = [];
  if (toolkit.skills) {
    parts.push(plural(toldSkills(toolkit.skills).length, 'skill'));
  }
  if (toolkit.servers) {
    const ready = toolkit.servers.filter((server) => server.status === 'ready').length;
    // An agent that does not say which servers are ready still says which it has.
    const has = toolkit.servers.every((server) => server.status === 'unknown');
    parts.push(plural(has ? toolkit.servers.length : ready, 'server'));
  }
  return parts.join(', ');
}

export function serverNote(server: Server): string {
  switch (server.status) {
    case 'ready':
      return server.tools === null ? 'Ready' : plural(server.tools, 'tool');
    case 'sign-in':
      return 'Sign in needed';
    case 'failed':
      return 'Did not start';
    case 'not-approved':
      return 'You have not approved it';
    case 'no-answer':
      return 'No answer yet';
    case 'absent':
      return 'Not seen in this conversation';
    case 'unknown':
      return 'State not known';
  }
}

/** The statuses that want something from you. */
export function needsAttention(server: Server): boolean {
  return server.status === 'sign-in' || server.status === 'failed';
}

// --- What has changed -------------------------------------------------------

/**
 * Compares what a conversation was given with what a new one would be.
 * `extra` are the skills an agent's answer leaves out but its conversations get,
 * or null while that is not known. Until it is, a skill only counts as gone if
 * an earlier answer had it: `known` says so. The rest may simply be one the
 * answer leaves out, and saying it is gone would be a guess.
 */
export function compareToolkits(
  given: ReadonlyArray<Skill>,
  answer: ReadonlyArray<Skill>,
  extra: ReadonlyArray<Skill> | null,
  known: (name: string) => boolean,
): ToolkitChange | null {
  const told = toldSkills(answer);
  const next = new Map([...told, ...(extra ?? [])].map((skill) => [skill.name, skill]));
  const had = new Set(given.map((skill) => skill.name));
  const missing = given.filter((skill) => !next.has(skill.name));
  const gone = extra === null ? missing.filter((skill) => known(skill.name)) : missing;
  const added = [...next.values()].filter((skill) => !had.has(skill.name));
  if (gone.length === 0 && added.length === 0) {
    return null;
  }
  return { newCount: extra === null ? null : next.size, gone, added };
}

// --- The list ---------------------------------------------------------------

export type ToolkitRow =
  | { kind: 'skill'; key: string; label: string; skill: Skill }
  | { kind: 'server'; key: string; server: Server }
  /** Several skills that came together, under one name that opens */
  | { kind: 'fold'; key: string; label: string; skills: Array<Skill> };

export interface ToolkitSection {
  place: Place;
  skills: number;
  servers: number;
  rows: Array<ToolkitRow>;
}

/** More than this many that came together are folded into one row. */
const FOLD_OVER = 3;

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);

function skillRow(skill: Skill, label: string): ToolkitRow {
  return { kind: 'skill', key: `skill ${skill.name}`, label, skill };
}

/** Groups a toolkit by where things come from, nearest first. Places with nothing are left out. */
export function toolkitSections(
  skills: ReadonlyArray<Skill>,
  servers: ReadonlyArray<Server>,
): Array<ToolkitSection> {
  return PLACES.flatMap((place) => {
    const here = skills.filter((skill) => skill.place === place);
    const serversHere = servers.filter((server) => server.place === place);
    if (here.length === 0 && serversHere.length === 0) {
      return [];
    }
    const sets = new Map<string | null, Array<Skill>>();
    for (const skill of here) {
      const set = sets.get(skill.from);
      if (set) {
        set.push(skill);
      } else {
        sets.set(skill.from, [skill]);
      }
    }
    const rows: Array<ToolkitRow> = [];
    for (const [from, members] of sets) {
      members.sort(byName);
      const folds = members.length > FOLD_OVER && (from !== null || place === 'agent');
      if (folds) {
        const label = from ?? 'Built in';
        rows.push({ kind: 'fold', key: `fold ${place} ${label}`, label, skills: members });
      } else {
        rows.push(...members.map((skill) => skillRow(skill, bareName(skill.name))));
      }
    }
    rows.push(
      ...serversHere
        .toSorted(byName)
        .map((server): ToolkitRow => ({ kind: 'server', key: `server ${server.name}`, server })),
    );
    return [{ place, skills: toldSkills(here).length, servers: serversHere.length, rows }];
  });
}

/** "62 skills, 12 servers", for a heading or a cell. */
export function sectionCount(section: Pick<ToolkitSection, 'skills' | 'servers'>): string {
  return [
    section.skills > 0 ? plural(section.skills, 'skill') : '',
    section.servers > 0 ? plural(section.servers, 'server') : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/**
 * The skills and servers a few typed letters find, nearest first. Only names are
 * searched: a skill found by a word deep in its description would look like a mistake.
 */
export function findInToolkit(
  skills: ReadonlyArray<Skill>,
  servers: ReadonlyArray<Server>,
  typed: string,
): Array<ToolkitSection> {
  const found = (name: string): boolean => matchText(name, typed) !== null;
  const sections = toolkitSections(
    skills.filter((skill) => found(skill.name)),
    servers.filter((server) => found(server.name)),
  );
  // What was found is shown, never folded away.
  return sections.map((section) => ({
    ...section,
    rows: section.rows.flatMap((row) =>
      row.kind === 'fold' ? row.skills.map((skill) => skillRow(skill, skill.name)) : [row],
    ),
  }));
}

// --- The landscape ----------------------------------------------------------

export interface LandscapeCell {
  count: string;
  /** What is there, in a few words, the most first */
  says: string;
  /** The servers here that want something from you, in words, or '' */
  wants: string;
}

export interface LandscapeRow {
  place: Place;
  cells: Array<LandscapeCell | null>;
}

/** "a", "a and b", "a, b and 3 more". */
export function listWords(words: ReadonlyArray<string>, most: number): string {
  if (words.length > most) {
    return `${words.slice(0, most).join(', ')} and ${words.length - most} more`;
  }
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

const CELL_WORDS = 4;

function cellOf(section: ToolkitSection | undefined): LandscapeCell | null {
  if (!section) {
    return null;
  }
  const sets: Array<{ word: string; size: number }> = [];
  const servers: Array<Server> = [];
  let onlyYou = 0;
  for (const row of section.rows) {
    if (row.kind === 'server') {
      servers.push(row.server);
    } else if (row.kind === 'fold') {
      const told = toldSkills(row.skills).length;
      onlyYou += row.skills.length - told;
      if (told > 0 && section.place !== 'agent') {
        sets.push({ word: `${row.label} ${told}`, size: told });
      }
    } else if (row.skill.onlyYou) {
      onlyYou += 1;
    } else {
      sets.push({ word: row.label, size: 1 });
    }
  }
  const signIn = servers.filter((server) => server.status === 'sign-in');
  const failed = servers.filter((server) => server.status === 'failed');
  const unapproved = servers.filter((server) => server.status === 'not-approved');
  const fine = servers.filter(
    (server) => !needsAttention(server) && server.status !== 'not-approved',
  );
  const skillWords = sets.toSorted((a, b) => b.size - a.size).map((set) => set.word);
  const says = [
    listWords(skillWords, CELL_WORDS),
    listWords(
      fine.map((server) => server.name),
      CELL_WORDS,
    ),
    onlyYou > 0 ? `${onlyYou} only you can start` : '',
  ].filter((part) => part !== '');
  const wants = [
    signIn.length > 0
      ? `${listWords(
          signIn.map((server) => server.name),
          2,
        )} ${signIn.length === 1 ? 'needs' : 'need'} signing in`
      : '',
    failed.length > 0
      ? `${listWords(
          failed.map((server) => server.name),
          2,
        )} did not start`
      : '',
    unapproved.length > 0
      ? `${listWords(
          unapproved.map((server) => server.name),
          2,
        )} ${unapproved.length === 1 ? 'waits' : 'wait'} for your approval`
      : '',
  ].filter((part) => part !== '');
  return { count: sectionCount(section), says: says.join('. '), wants: wants.join('. ') };
}

/** The table: a row for each place anything comes from, a cell for each agent. */
export function landscapeRows(agents: ReadonlyArray<AgentToolkit>): Array<LandscapeRow> {
  const sections = agents.map((agent) => toolkitSections(agent.skills ?? [], agent.servers ?? []));
  return PLACES.flatMap((place) => {
    const cells = sections.map((mine) => cellOf(mine.find((section) => section.place === place)));
    return cells.every((cell) => cell === null) ? [] : [{ place, cells }];
  });
}

export interface FoundRow {
  kind: 'skill' | 'server';
  name: string;
  /** Where it comes from, for the agents that have it */
  from: string;
  /** In the order of the agents: has it, has it but only you can start it, or does not */
  has: Array<'yes' | 'only-you' | 'no'>;
}

/** What a few letters find across every agent: one row for each name, however many have it. */
export function findInLandscape(
  agents: ReadonlyArray<AgentToolkit>,
  typed: string,
): Array<FoundRow> {
  const rows = new Map<string, FoundRow & { places: Set<string>; nearest: number }>();
  for (const [at, agent] of agents.entries()) {
    const add = (
      kind: FoundRow['kind'],
      name: string,
      item: { place: Place; from: string | null },
      has: 'yes' | 'only-you',
    ): void => {
      const key = `${kind} ${name}`;
      const row = rows.get(key) ?? {
        kind,
        name,
        from: '',
        has: agents.map(() => 'no' as const),
        places: new Set<string>(),
        nearest: PLACES.length,
      };
      // Two skills can share a bare name; one the agent is told about says more.
      row.has[at] = row.has[at] === 'yes' ? 'yes' : has;
      const place = placeName(item.place, agent.agent);
      row.places.add(
        item.place === 'plugins' && item.from !== null ? `Plugin ${item.from}` : place,
      );
      row.nearest = Math.min(row.nearest, PLACES.indexOf(item.place));
      rows.set(key, row);
    };
    for (const skill of agent.skills ?? []) {
      if (matchText(skill.name, typed)) {
        add('skill', bareName(skill.name), skill, skill.onlyYou ? 'only-you' : 'yes');
      }
    }
    for (const server of agent.servers ?? []) {
      if (matchText(server.name, typed)) {
        add('server', server.name, server, 'yes');
      }
    }
  }
  return [...rows.values()]
    .sort((a, b) => a.nearest - b.nearest || a.name.localeCompare(b.name))
    .map(({ kind, name, has, places }) => ({ kind, name, has, from: [...places].join(', ') }));
}

// --- Taking one away --------------------------------------------------------

/** Quotes a word for the shell, if it needs it. */
function shellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * The command that takes a server away, or null where there is none longo can
 * be sure of. longo never runs it: it is yours to copy.
 */
export function removeServerCommand(agent: ToolkitAgent, server: Server): string | null {
  const name = shellWord(server.name);
  if (agent === 'claude') {
    const scopes: Partial<Record<Place, string>> = {
      folder: 'project',
      here: 'local',
      you: 'user',
    };
    const scope = scopes[server.place];
    return scope === undefined ? null : `claude mcp remove --scope ${scope} ${name}`;
  }
  if (agent === 'codex') {
    return server.place === 'you' ? `codex mcp remove ${name}` : null;
  }
  return server.place === 'you' ? `agy mcp remove ${name}` : null;
}

// --- In words ---------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** "just now", "2 min ago", "3 h ago", "4 days ago". */
export function agoText(at: number, now: number): string {
  const passed = Math.max(0, now - at);
  if (passed < MINUTE) {
    return 'just now';
  }
  if (passed < HOUR) {
    return `${Math.floor(passed / MINUTE)} min ago`;
  }
  return passed < 24 * HOUR
    ? `${Math.floor(passed / HOUR)} h ago`
    : `${plural(Math.floor(passed / (24 * HOUR)), 'day')} ago`;
}

/** What stands in the way of asking an agent, in a few words. */
export function problemText(problem: ToolkitProblem, agent: ToolkitAgent): string {
  const name = AGENT_NAMES[agent];
  switch (problem.kind) {
    case 'not-installed':
      return `${name} is not on this Mac`;
    case 'not-trusted':
      return `Not asked yet. Start ${name} here and say you trust the folder`;
    case 'failed':
      return `Could not ask ${name}`;
  }
}

/** Where a skill or a server comes from, as a sentence would say it. */
export function originText(item: Pick<Skill, 'place' | 'from'>, agent: ToolkitAgent): string {
  const from = item.from;
  switch (item.place) {
    case 'folder':
      return 'This folder. Everyone who has the repository gets it';
    case 'here':
      return 'Your own settings for this folder';
    case 'you':
      return 'Your own settings. You have it in every folder';
    case 'plugins':
      return from === null ? 'A plugin' : `The plugin ${from}`;
    case 'account':
      return from === null || from === 'Connectors'
        ? placeName('account', agent)
        : `${placeName('account', agent)}, with ${from}`;
    case 'agent':
      return placeName('agent', agent);
    case 'unplaced':
      return from === null ? 'longo cannot tell' : `${from}, which longo cannot place any more`;
  }
}
