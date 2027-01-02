// Knows the toolkit of each agent in each folder. It shows what it was told
// last, asks again only when something could have changed, and lets a
// conversation's own record correct it.
//
//   kept    what was answered last. Nothing is asked.
//   look    compares the agent's settings with those of the last answer, and
//           asks if they differ. This is what opening a session does.
//   force   asks whatever the settings say. This is the refresh button.
//
// One question is asked at a time, however many sessions are open.

import type {
  AgentToolkit,
  Landscape,
  Server,
  SessionToolkit,
  ToolkitAgent,
  ToolkitLook,
  ToolkitProblem,
} from '@shared/toolkit.ts';
import { bareName, compareToolkits, TOOLKIT_AGENTS } from '@shared/toolkit.ts';
import type { SkillsAnswer } from './ask-agents.ts';
import type { ClaudeRecord } from './claude-record.ts';
import type { CodexRecord } from './codex-record.ts';
import { codexChange, codexGivenServers, codexGivenSkills } from './given-codex.ts';
import { givenServers, givenSkills } from './given.ts';
import type { KeptToolkits } from './kept-toolkits.ts';
import type { RecordReader } from './record-reader.ts';

export interface ToolkitsParts {
  kept: KeptToolkits;
  /** What Claude Code's conversations were given */
  records: RecordReader<ClaudeRecord>;
  /** What Codex's were */
  codexRecords: RecordReader<CodexRecord>;
  now: () => number;
  /** The agent's program, or null if it is not on this Mac */
  program: (agent: ToolkitAgent) => Promise<string | null>;
  /** Reads your shell's setup again, for a program or a token that was added since */
  forgetEnvironment: () => void;
  trusted: (agent: ToolkitAgent, folder: string) => Promise<boolean>;
  fingerprint: (agent: ToolkitAgent, program: string, folder: string) => Promise<string>;
  askSkills: (agent: ToolkitAgent, program: string, folder: string) => Promise<SkillsAnswer>;
  askServers: (agent: ToolkitAgent, program: string, folder: string) => Promise<Array<Server>>;
  onChange: () => void;
  warn: (message: string, error: unknown) => void;
}

/** What the toolkits need to know of a session. */
export interface ToolkitSession {
  id: string;
  agent: ToolkitAgent;
  folder: string;
  /** The conversation its agent holds, or null if that is not known */
  conversation: string | null;
  /**
   * True once the agent is running past its question whether to trust the
   * folder. Claude Code asks that every time in your home folder, and keeps no
   * answer there, so this is the only way to tell.
   */
  letIn: boolean;
}

export interface Toolkits {
  session: (session: ToolkitSession, how: ToolkitLook) => Promise<SessionToolkit>;
  landscape: (folder: string, how: ToolkitLook) => Promise<Landscape>;
  /** The SKILL.md of a skill in an answer, or null. No other file can be asked for. */
  skillFile: (agent: ToolkitAgent, folder: string, name: string) => string | null;
}

/** An answer older than this is asked again at the next look. Some changes leave no trace on this Mac. */
const ANSWER_LASTS_MS = 24 * 60 * 60 * 1000;
/** Whether a server is connected changes by itself, so that is checked again sooner. */
const SERVERS_LAST_MS = 10 * 60 * 1000;

type Subject = 'skills' | 'servers';

function keyOf(agent: ToolkitAgent, folder: string, subject: Subject): string {
  return `${subject} ${agent} ${folder}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
}

export function createToolkits(parts: ToolkitsParts): Toolkits {
  const { kept, records } = parts;
  /** What is being asked or waits to be, by agent, folder and subject */
  const asking = new Set<string>();
  /** What went wrong the last time, and for which settings, so that it is not tried over and over */
  const failures = new Map<string, { fingerprint: string; problem: ToolkitProblem }>();
  /** The settings as they were at the last look */
  const fingerprints = new Map<string, string>();
  /** The folders an agent has been seen running in, past its question about trust */
  const letIn = new Set<string>();
  let line: Promise<unknown> = Promise.resolve();

  const problemNow = (
    agent: ToolkitAgent,
    folder: string,
    subject: Subject,
  ): ToolkitProblem | null => failures.get(keyOf(agent, folder, subject))?.problem ?? null;

  const keepSkills = (
    agent: ToolkitAgent,
    folder: string,
    fingerprint: string,
    askedAt: number,
    answer: SkillsAnswer,
  ): void => {
    const before = kept.answer(agent, folder);
    // An answer that came too early to be whole does not replace one that was.
    if (answer.partial && before?.fingerprint === fingerprint && !before.partial) {
      return;
    }
    const same =
      before !== null &&
      before.fingerprint === fingerprint &&
      JSON.stringify(before.skills) === JSON.stringify(answer.skills);
    kept.keep({
      agent,
      folder,
      fingerprint,
      askedAt,
      since: same ? before.since : askedAt,
      ...answer,
      servers: before?.servers ?? null,
    });
  };

  /** Puts a question at the end of the line. */
  const enqueue = (
    agent: ToolkitAgent,
    program: string,
    folder: string,
    subject: Subject,
    fingerprint: string,
  ): void => {
    const key = keyOf(agent, folder, subject);
    if (asking.has(key)) {
      return;
    }
    asking.add(key);
    const job = async (): Promise<void> => {
      const askedAt = parts.now();
      try {
        if (subject === 'skills') {
          const answer = await parts.askSkills(agent, program, folder);
          keepSkills(agent, folder, fingerprint, askedAt, answer);
        } else {
          const list = await parts.askServers(agent, program, folder);
          const answer = kept.answer(agent, folder);
          if (answer) {
            kept.keep({ ...answer, servers: { askedAt, fingerprint, list } });
          }
        }
        failures.delete(key);
      } catch (error) {
        parts.warn(`Could not ask ${agent} for its ${subject}`, error);
        failures.set(key, { fingerprint, problem: { kind: 'failed', why: messageOf(error) } });
      } finally {
        asking.delete(key);
        parts.onChange();
      }
    };
    line = line.then(job);
  };

  /** Finds out whether an agent has to be asked, and asks it. It does not wait for the answer. */
  const look = async (agent: ToolkitAgent, folder: string, how: ToolkitLook): Promise<void> => {
    if (how.look === 'kept') {
      return;
    }
    const force = how.look === 'force';
    const key = keyOf(agent, folder, 'skills');
    const program = await parts.program(agent);
    if (program === null) {
      const problem: ToolkitProblem = { kind: 'not-installed', why: 'It is not on this Mac' };
      failures.set(key, { fingerprint: '', problem });
      return;
    }
    if (!letIn.has(`${agent} ${folder}`) && !(await parts.trusted(agent, folder))) {
      const why = 'You have not told it to trust this folder';
      failures.set(key, { fingerprint: '', problem: { kind: 'not-trusted', why } });
      return;
    }
    const fingerprint = await parts.fingerprint(agent, program, folder);
    fingerprints.set(`${agent} ${folder}`, fingerprint);
    const answer = kept.answer(agent, folder);
    const now = parts.now();

    const failed = (subject: Subject): boolean =>
      failures.get(keyOf(agent, folder, subject))?.fingerprint === fingerprint;
    const current =
      answer !== null &&
      answer.fingerprint === fingerprint &&
      !answer.partial &&
      now - answer.askedAt < ANSWER_LASTS_MS;
    if (current && !failed('skills')) {
      failures.delete(key);
    }
    if (force || (!current && !failed('skills'))) {
      enqueue(agent, program, folder, 'skills', fingerprint);
    }
    const checked = answer?.servers ?? null;
    const serversCurrent =
      checked !== null &&
      checked.fingerprint === fingerprint &&
      now - checked.askedAt < SERVERS_LAST_MS;
    if (how.servers && (force || (!serversCurrent && !failed('servers')))) {
      enqueue(agent, program, folder, 'servers', fingerprint);
    }
  };

  const view = (agent: ToolkitAgent, folder: string): AgentToolkit => {
    const answer = kept.answer(agent, folder);
    // What Claude's answer leaves out but every conversation gets belongs in the picture.
    const extra = agent === 'claude' ? (kept.extra()?.skills ?? null) : [];
    const answered = new Set((answer?.skills ?? []).map((skill) => skill.name));
    const more = (extra ?? []).filter((skill) => !answered.has(skill.name));
    return {
      agent,
      folder,
      skills: answer ? [...answer.skills, ...more] : null,
      mayMiss: extra === null,
      servers: answer?.servers?.list ?? null,
      unreadable: answer?.unreadable ?? [],
      partial: answer?.partial ?? false,
      askedAt: answer?.askedAt ?? null,
      serversAskedAt: answer?.servers?.askedAt ?? null,
      asking: asking.has(keyOf(agent, folder, 'skills')),
      askingServers: asking.has(keyOf(agent, folder, 'servers')),
      problem: problemNow(agent, folder, 'skills'),
      serversProblem: problemNow(agent, folder, 'servers'),
    };
  };

  /** Which other agents are known to have each skill in this folder. */
  const othersIn = (agent: ToolkitAgent, folder: string): SessionToolkit['others'] => {
    const others = new Map<string, Array<ToolkitAgent>>();
    for (const other of TOOLKIT_AGENTS.filter((candidate) => candidate !== agent)) {
      const names = new Set(
        (kept.answer(other, folder)?.skills ?? []).map((skill) => bareName(skill.name)),
      );
      for (const name of names) {
        others.set(name, [...(others.get(name) ?? []), other]);
      }
    }
    return Object.fromEntries(others);
  };

  /** Finds out which agents have to be asked about a folder, and asks those. */
  const lookAtAll = async (folder: string, how: ToolkitLook): Promise<void> => {
    if (how.look === 'force') {
      parts.forgetEnvironment();
    }
    // The skills of every agent first: they are quick, and the servers are not.
    for (const agent of TOOLKIT_AGENTS) {
      await look(agent, folder, { ...how, servers: false });
    }
    if (how.servers) {
      for (const agent of TOOLKIT_AGENTS) {
        await look(agent, folder, { look: how.look, servers: true });
      }
    }
  };
  // An answer can come while the other agents are still being looked at. What is
  // known then waits for that, or it would pass for an answer from all of them.
  let looked: Promise<unknown> = Promise.resolve();

  /** A record, or null if it says nothing or cannot be read. Then the agent's answer is shown. */
  const recordOf = <Told>(reader: RecordReader<Told>, conversation: string): Promise<Told | null> =>
    reader.read(conversation).catch((error: unknown) => {
      parts.warn('Could not read what a conversation was given', error);
      return null;
    });

  /** What a Codex conversation was given, over what Codex answers. */
  const withCodexRecord = async (
    shown: SessionToolkit,
    conversation: string,
  ): Promise<SessionToolkit> => {
    const { toolkit } = shown;
    const { agent, folder } = toolkit;
    const record = await recordOf(parts.codexRecords, conversation);
    if (!record || record.givenAt === null) {
      return shown;
    }
    const answer = kept.answer(agent, folder);
    const given = codexGivenSkills(record, answer);
    const onlyYou = (answer?.skills ?? []).filter((skill) => skill.onlyYou);
    // An answer that is out of date or not whole is nothing to compare with.
    // One that already held when the conversation was given its skills still
    // does: what the two differ in then is not something that changed.
    const comparable =
      answer !== null &&
      !answer.partial &&
      fingerprints.get(`${agent} ${folder}`) === answer.fingerprint &&
      record.givenAt < answer.since;
    return {
      ...shown,
      givenAt: record.givenAt,
      toolkit: {
        ...toolkit,
        skills: [...given, ...onlyYou.filter((skill) => !record.skills.has(skill.name))],
        servers: codexGivenServers(record, answer),
      },
      change: comparable ? codexChange(record, given, answer) : null,
    };
  };

  return {
    session: async (session, how) => {
      const { agent, folder, conversation } = session;
      if (session.letIn) {
        letIn.add(`${agent} ${folder}`);
      }
      await look(agent, folder, how);
      const toolkit = view(agent, folder);
      const shown: SessionToolkit = {
        sessionId: session.id,
        toolkit,
        givenAt: null,
        change: null,
        others: othersIn(agent, folder),
      };
      if (agent === 'codex' && conversation !== null) {
        return withCodexRecord(shown, conversation);
      }
      // Antigravity's record is not read yet.
      if (agent !== 'claude' || conversation === null) {
        return shown;
      }
      const record = await recordOf(records, conversation);
      if (!record || record.givenAt === null) {
        return shown;
      }
      const answer = kept.answer(agent, folder);
      const current =
        answer !== null && fingerprints.get(`${agent} ${folder}`) === answer.fingerprint;
      const fresh = current && record.givenAt >= answer.since;
      const extra = kept.extra();
      const all = {
        record,
        answer,
        extra: extra?.skills ?? [],
        ownServers: extra?.servers ?? [],
        placeOf: kept.placeOf,
        fresh,
      };
      const given = givenSkills(all);
      const servers = givenServers(all);
      if (fresh) {
        const answered = new Set(
          answer.skills.filter((skill) => !skill.onlyYou).map((skill) => skill.name),
        );
        kept.learnExtra({
          skills: given.filter((skill) => !answered.has(skill.name)),
          servers: (servers ?? [])
            .filter((server) => server.place === 'agent')
            .map((server) => server.name),
        });
      }
      const onlyYou = (answer?.skills ?? []).filter((skill) => skill.onlyYou);
      return {
        ...shown,
        givenAt: record.givenAt,
        toolkit: {
          ...toolkit,
          skills: [...given, ...onlyYou.filter((skill) => !record.skills.has(skill.name))],
          servers,
        },
        // Against an answer that is out of date there is nothing to compare.
        change: current
          ? compareToolkits(
              given,
              answer.skills,
              kept.extra()?.skills ?? null,
              (name) => kept.placeOf(name) !== null,
            )
          : null,
      };
    },

    landscape: async (folder, how) => {
      if (how.look === 'kept') {
        await looked;
      } else {
        const looking = lookAtAll(folder, how);
        looked = Promise.allSettled([looked, looking]);
        await looking;
      }
      return { folder, agents: TOOLKIT_AGENTS.map((agent) => view(agent, folder)) };
    },

    skillFile: (agent, folder, name) =>
      kept.answer(agent, folder)?.skills.find((skill) => skill.name === name)?.path ?? null,
  };
}
