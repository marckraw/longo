// Reads, from a conversation's own record, which skills and servers Codex gave
// it. Codex tells the model what it has, and writes down beside it, in lines
// called world_state, what it has told so far: once as a whole, and after that
// only what changed. Those lines are all that is read. What the messages say is
// not, because a message can also quote a list. This is tied to how Codex works
// today (versions 0.155 to 0.180, December 2026). What reads differently is not
// half understood: nothing is known then, until Codex writes the whole again.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { followRecords } from './record-reader.ts';
import type { RecordReader } from './record-reader.ts';

const lineSchema = z.object({
  type: z.string(),
  timestamp: z.string().optional(),
  payload: z.unknown(),
});
const partsSchema = z.record(z.string(), z.json());
type Parts = z.infer<typeof partsSchema>;
type Json = Parts[string];
const worldSchema = z.object({ full: z.boolean(), state: partsSchema });
const eventSchema = z.object({ type: z.string(), model_context_window: z.number().nullish() });

const stateSchema = z.object({
  /** Strict, because Codex is trying out another way to write this one down */
  host_skills: z.strictObject({ body: z.string().optional(), includeInstructions: z.boolean() }),
  /** The same for skills that are not on this Mac */
  skills: z.object({ body: z.string().optional() }).optional(),
  cloud_skills: z.object({ body: z.string().optional() }).optional(),
  /** The sets of tools the model can look up, by name. Absent when there are none. */
  tools: z.record(z.string(), z.string()).optional(),
  /** The tools it has at hand, as "set" and "set.tool" */
  top_level_tools: z
    .union([
      z.object({ tools: z.record(z.string(), z.string()) }).transform(({ tools }) => tools),
      z.record(z.string(), z.string()),
    ])
    .optional(),
});
const PARTS = Object.keys(stateSchema.shape);

export interface CodexRecord {
  /** When the conversation was last told its skills, in ms. Null while what it was told is not known. */
  givenAt: number | null;
  skills: Set<string>;
  /** What each skill was said to be for. Codex often leaves that out. */
  about: Map<string, string>;
  /** True if Codex may have left skills out because the list was too long. It does not write that down. */
  mayBeCut: boolean;
  /** The sets of tools it has, such as "mcp__chat". Codex does not say how many tools are in each. */
  toolSets: Set<string>;
  /** True if that is every set, so that a server without one is not there */
  everyToolSet: boolean;
  /** How many tokens its model can hold, or null while that is not known */
  holds: number | null;
  /** What Codex has written down so far, or null while that is not known */
  state: Parts | null;
  /** How often it was written down since the conversation began */
  tellings: number;
}

export function emptyCodexRecord(): CodexRecord {
  return {
    givenAt: null,
    skills: new Set(),
    about: new Map(),
    mayBeCut: false,
    toolSets: new Set(),
    everyToolSet: false,
    holds: null,
    state: null,
    tellings: 0,
  };
}

/** The words in a line that make it worth reading. The rest of a record is never parsed. */
const TELLING = ['"world_state"', '"compacted"', '"thread_rolled_back"', '"task_started"'];
const ABOUT_MAX = 400;
const LIST_HEADING = '\n### Available skills\n';
/** The longest a line in the list of skills can be, in characters */
const LINE_MAX = 1300;

/**
 * True if a list is so long that Codex may have left skills out of it. It gives
 * the list a fiftieth of what the model can hold, at four characters a token,
 * or 8000 characters if it does not know how much that is.
 */
function isNearlyFull(list: string, holds: number | null): boolean {
  const most = holds === null ? 8000 : Math.floor(holds / 50) * 4;
  return list.length + LINE_MAX > most;
}

function isParts(value: Json | undefined): value is Parts {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** What a change makes of what was there: a JSON merge patch (RFC 7386), where null takes away. */
function changed(before: Parts, change: Parts): Parts {
  const after = new Map(Object.entries(before));
  for (const [name, value] of Object.entries(change)) {
    const was = after.get(name);
    if (value === null) {
      after.delete(name);
    } else {
      after.set(name, isParts(value) ? changed(isParts(was) ? was : {}, value) : value);
    }
  }
  return Object.fromEntries(after);
}

interface Listed {
  name: string;
  about: string;
}

/**
 * The skills in Codex's list. A line is "- name: about (file: path)", and can
 * lack what it is about, the path or both, or have "[r0]" in place of the path.
 */
function listedSkills(body: string): Array<Listed> {
  const at = body.indexOf(LIST_HEADING);
  if (at === -1) {
    throw new Error('its skills are not a list');
  }
  const [list = ''] = body.slice(at + LIST_HEADING.length).split(/^#/m);
  return list
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const match = /^- (?<name>\S.*?)(?: \[r\d+\])?(?:: (?<rest>.*))?$/.exec(line)?.groups;
      const name = match?.['name'];
      if (name === undefined) {
        throw new Error('a line in its list of skills could not be read');
      }
      const rest = match?.['rest'] ?? '';
      const path = rest.lastIndexOf('(file: ');
      return { name, about: (path === -1 ? rest : rest.slice(0, path)).trim() };
    });
}

/** Works out what the conversation has from what Codex has written down. */
function takeStock(record: CodexRecord): void {
  const parsed = stateSchema.safeParse(record.state);
  if (!parsed.success) {
    throw new Error('what it was told is written in another way');
  }
  const {
    host_skills: host,
    skills,
    cloud_skills: cloud,
    tools,
    top_level_tools: top,
  } = parsed.data;
  if (!host.includeInstructions) {
    throw new Error('it is set not to be told its skills');
  }
  if (skills?.body !== undefined || cloud?.body !== undefined) {
    throw new Error('it has skills that are not on this Mac');
  }
  const listed = host.body === undefined ? [] : listedSkills(host.body);
  record.skills = new Set(listed.map(({ name }) => name));
  record.about = new Map(
    listed.flatMap(({ name, about }) => (about === '' ? [] : [[name, about.slice(0, ABOUT_MAX)]])),
  );
  // Codex drops everything skills are about before it leaves one out.
  record.mayBeCut = record.about.size === 0 && isNearlyFull(host.body ?? '', record.holds);
  record.toolSets = new Set([
    ...Object.keys(tools ?? {}),
    ...Object.keys(top ?? {}).map((name) => name.split('.')[0] ?? name),
  ]);
  record.everyToolSet = tools !== undefined && top !== undefined;
}

/**
 * Takes one line of a record into account. `onIgnored` hears, once, why what
 * the conversation was given is not known from this line on.
 */
export function readCodexLine(
  record: CodexRecord,
  line: string,
  onIgnored: (why: string) => void,
): void {
  if (!TELLING.some((word) => line.includes(word))) {
    return;
  }
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return;
  }
  const entry = lineSchema.safeParse(value);
  if (!entry.success) {
    return;
  }
  const { type, timestamp, payload } = entry.data;
  const forget = (why: string): void => {
    record.state = null;
    record.givenAt = null;
    onIgnored(why);
  };
  // Compacting starts over: the whole is written again right after it.
  if (type === 'compacted') {
    record.state = null;
    record.givenAt = null;
    return;
  }
  if (type === 'event_msg') {
    // Taking a turn back takes back what was told in it. If it was told only
    // once, that still stands, or the whole is written again.
    const event = eventSchema.safeParse(payload).data;
    if (event?.type === 'task_started') {
      record.holds = event.model_context_window ?? null;
    }
    if (event?.type === 'thread_rolled_back' && record.state !== null && record.tellings > 1) {
      forget('turns were taken back');
    }
    return;
  }
  if (type !== 'world_state') {
    return;
  }
  const world = worldSchema.safeParse(payload);
  if (!world.success) {
    forget('a line reads differently');
    return;
  }
  const { full, state } = world.data;
  const mine = Object.fromEntries(Object.entries(state).filter(([name]) => PARTS.includes(name)));
  // A change to something unknown says nothing, and most changes are about other things.
  if (!full && (record.state === null || Object.keys(mine).length === 0)) {
    return;
  }
  record.state = full || record.state === null ? mine : changed(record.state, mine);
  record.tellings += 1;
  try {
    takeStock(record);
  } catch (error) {
    forget(error instanceof Error ? error.message : String(error));
    return;
  }
  if (full || 'host_skills' in mine) {
    const at = Date.parse(timestamp ?? '');
    record.givenAt = Number.isNaN(at) ? null : at;
  }
}

/**
 * `codexFolder` is where Codex keeps its data. Its records are in folders by
 * year, month and day, and named for when they began and for their conversation.
 */
export function createCodexRecordReader(
  codexFolder: string,
  onIgnored: (why: string) => void,
): RecordReader<CodexRecord> {
  return followRecords({
    find: async (conversation) => {
      const sessions = join(codexFolder, 'sessions');
      const names = await readdir(sessions, { recursive: true }).catch(() => []);
      const name = names.find((candidate) => candidate.endsWith(`-${conversation}.jsonl`));
      return name === undefined ? null : join(sessions, name);
    },
    empty: emptyCodexRecord,
    readLine: (record, line) => readCodexLine(record, line, onIgnored),
  });
}
