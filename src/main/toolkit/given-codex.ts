// Turns the record of a Codex conversation into a toolkit. Codex names things
// its own way, so this is apart from what does the same for Claude Code.

import { compareToolkits } from '@shared/toolkit.ts';
import type { Answer, Server, Skill, ToolkitChange } from '@shared/toolkit.ts';
import type { CodexRecord } from './codex-record.ts';
import { ACCOUNT_SERVER } from './read-codex.ts';

/** The skills a conversation was given. Where one is from is only known if Codex still answers with it. */
export function codexGivenSkills(record: CodexRecord, answer: Answer | null): Array<Skill> {
  const answered = new Map((answer?.skills ?? []).map((skill) => [skill.name, skill]));
  return [...record.skills].map((name): Skill => {
    const known = answered.get(name);
    const about = record.about.get(name) ?? null;
    if (known) {
      return { ...known, about: known.about ?? about, onlyYou: false };
    }
    return {
      name,
      place: 'unplaced',
      from: name.includes(':') ? name.slice(0, name.indexOf(':')) : null,
      path: null,
      about,
      tokens: null,
      onlyYou: false,
    };
  });
}

const PREFIX = 'mcp__';

/**
 * True if a set of tools is a server's. Codex writes a server's name with "_"
 * for anything but letters and digits, and adds a mark to it if that makes two
 * the same. The account's server has a set for each app.
 */
function isSetOf(server: string, set: string): boolean {
  const name = server.replaceAll(/\W/gu, '_');
  const own = set.startsWith(PREFIX) ? set.slice(PREFIX.length) : set;
  if (!own.startsWith(name)) {
    return false;
  }
  const rest = own.slice(name.length);
  return (
    rest === '' ||
    /^_[0-9a-f]{12}$/.test(rest) ||
    (server === ACCOUNT_SERVER && rest.startsWith('__'))
  );
}

/**
 * The servers a conversation has, and those it does not have although they were
 * there when they were last checked. A record with no server's tools says
 * nothing about servers, so then the last check stands.
 */
export function codexGivenServers(
  record: CodexRecord,
  answer: Answer | null,
): Array<Server> | null {
  const list = answer?.servers?.list ?? null;
  const left = new Set([...record.toolSets].filter((set) => set.startsWith(PREFIX)));
  if (left.size === 0) {
    return list;
  }
  const given = { status: 'ready', tools: null, why: null } as const;
  const known = (list ?? []).map((server): Server => {
    const sets = [...record.toolSets].filter((set) => isSetOf(server.name, set));
    for (const set of sets) {
      left.delete(set);
    }
    if (sets.length > 0) {
      return { ...server, ...given };
    }
    // One without tools has nothing the record could name.
    const gone = record.everyToolSet && server.status === 'ready' && server.tools !== 0;
    return gone ? { ...server, status: 'absent', tools: null } : server;
  });
  const account = [...left].filter((set) => isSetOf(ACCOUNT_SERVER, set));
  for (const set of account) {
    left.delete(set);
  }
  return [
    ...known,
    ...(account.length > 0
      ? [{ name: ACCOUNT_SERVER, place: 'account', from: null, ...given } as const]
      : []),
    ...[...left].map((set): Server => ({
      name: set.slice(PREFIX.length),
      place: 'unplaced',
      from: null,
      ...given,
    })),
  ];
}

/** How what a new conversation would be given differs from what this one was. */
export function codexChange(
  record: CodexRecord,
  given: ReadonlyArray<Skill>,
  answer: Answer,
): ToolkitChange | null {
  const change = compareToolkits(given, answer.skills, [], () => true);
  if (!change || !record.mayBeCut) {
    return change;
  }
  // A skill that is not in the list may have been there and left out of it, so none is called new.
  return change.gone.length === 0 ? null : { newCount: null, gone: change.gone, added: [] };
}
