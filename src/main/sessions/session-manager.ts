// Runs the shells. One session is one shell process with its terminal.

import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { spawn } from 'node-pty';
import type { IPty } from 'node-pty';
import { STARTING_SIZE } from '@shared/ipc.ts';
import type { TerminalSize } from '@shared/ipc.ts';
import { tidySessionName } from '@shared/session-labels.ts';
import { fitToType, shortCommand } from '@shared/running-command.ts';
import { claudeStart, codexResume } from '@shared/session-restore.ts';
import type { RestorableSession, RestoreAction } from '@shared/session-restore.ts';
import type { GroupId, SessionId, SessionInfo } from '@shared/types.ts';
import { log } from '../logger.ts';
import { readRunningCopy } from './claude-conversations.ts';
import { codexConversations, namedConversation, readCodexThreads } from './codex-conversations.ts';
import {
  folderMayHaveChanged,
  foregroundProcessOf,
  readProcessTable,
  readStartTimes,
  readWorkingFolders,
  settledForeground,
} from './foreground.ts';
import type { ForegroundProcess } from './foreground.ts';

interface LiveSession {
  info: SessionInfo;
  /** The conversation its Claude Code holds, as far as is known, or null with none running */
  conversation: string | null;
  /** What it has in the foreground, as it would be typed, or null while its shell is idle */
  running: string | null;
  /** The program and command line `command` was worked out from, so it is worked out once */
  runningFrom: string;
  /** The program last seen in the foreground, written the short way, whatever its length */
  command: string;
  /**
   * A command that was typed at its prompt after a restart and left for you.
   * It stays what the session "was running" until you press Enter or clear the line.
   */
  offered: string | null;
  /**
   * Until when a conversation is kept although no agent is seen: the agent that
   * was asked to resume it takes a moment to start.
   */
  resumingUntil: number;
  /** True once an agent has been seen in the foreground */
  agentSeen: boolean;
  pty: IPty;
  /** The foreground program found on the last check, shown only once it has stayed */
  lastSeenForeground: string;
  /** The process that was in the foreground on the last check, or null before the first */
  leaderPid: number | null;
  /** True if it printed something or was typed into since the last check */
  stirred: boolean;
  /** Output waiting to be sent to the window in one message */
  pending: string;
  /** How much it has sent to the window that the terminal there has not taken in yet, in characters */
  ahead: number;
  /** True while its shell is held back because the window is that far behind */
  heldBack: boolean;
  flushTimer: NodeJS.Timeout | null;
}

export interface SessionEvents {
  /** A session printed something */
  onData: (id: SessionId, data: string) => void;
  /** The list of sessions, or something about one of them, changed */
  onChange: () => void;
  /** A session started, or something that is kept about it changed */
  onSave: (session: RestorableSession) => void;
  /** A session ended for good. Not called for the sessions the app ends as it quits. */
  onEnd: (id: SessionId) => void;
  /** It became known, or changed, which conversation a Codex holds. That takes a while after it began. */
  onCodexConversation: () => void;
}

export interface SessionManager {
  list: () => Array<SessionInfo>;
  /** The conversation a session's agent holds, or null if it has none or that is not known */
  conversation: (id: SessionId) => string | null;
  /**
   * Starts a shell. Without a size it starts at the starting size and is resized
   * once it is shown. It starts in the folder of the session `besideId`, or in
   * the home folder if there is none or its folder has gone.
   */
  create: (
    groupId: GroupId | null,
    size: TerminalSize | null,
    besideId: SessionId | null,
  ) => SessionInfo;
  /**
   * Brings back a session from before a restart: the same session, with a new
   * shell. Once that shell is ready, what the session was running is run in it
   * again, or typed at its prompt and left for you: see restoreAction.
   */
  restore: (
    session: RestorableSession,
    size: TerminalSize | null,
    action: RestoreAction,
  ) => SessionInfo;
  /**
   * Says the window is listening. Until then what the sessions print is held
   * back, so that nothing a shell says while the window loads is lost.
   */
  attach: () => void;
  close: (id: SessionId) => void;
  /** The program a session's shell is running, looked up now, or null while it is at its prompt */
  running: (id: SessionId) => Promise<string | null>;
  write: (id: SessionId, data: string) => void;
  /** The window's terminal has taken in `count` more characters of what a session printed */
  wrote: (id: SessionId, count: number) => void;
  resize: (id: SessionId, size: TerminalSize) => void;
  /** Puts a session in a group, or in none */
  move: (id: SessionId, groupId: GroupId | null) => void;
  /** Moves several sessions to one group and says so once, so they are never seen half moved */
  moveMany: (ids: ReadonlyArray<SessionId>, groupId: GroupId | null) => void;
  /** Gives a session a name that stays, or with null goes back to naming it automatically */
  rename: (id: SessionId, name: string | null) => void;
  /** Notes that sessions were touched at `at`: typed in, at work, or kept when tidying up */
  touch: (ids: ReadonlyArray<SessionId>, at: number) => void;
  /** Makes it `ms` longer since every session was touched. Only QA runs use this. */
  age: (ms: number) => void;
  /** Makes `ids` exactly the sessions of the group; any other session it held becomes ungrouped */
  setGroupMembers: (groupId: GroupId, ids: Array<SessionId>) => void;
  /** The sessions in a group, and ungroups them */
  releaseGroup: (groupId: GroupId) => Array<SessionId>;
  /**
   * Ends every session and resolves once their shells have gone. The app must
   * wait for this before it quits: a shell that reports its exit while the app
   * is already shutting down crashes the shell bridge. Sessions ended this way
   * stay saved, so they come back when the app next starts. It does not wait for
   * ever: it resolves with how many shells were still there when it gave up.
   */
  closeAll: () => Promise<number>;
}

const POLL_MS = 1500;
/**
 * How often every session's folder is read whether or not it can have changed.
 * A folder can be renamed under a shell that does nothing.
 */
const FOLDERS_ANYWAY_MS = 30_000;
/** Output is gathered for this long before it is sent, so a busy program does not flood the window. */
const FLUSH_MS = 6;
/**
 * How far a shell may get ahead of the window, in characters: what it printed
 * that the terminal there has not taken in yet. Past this the shell is held
 * back, as a pipe holds back a program that writes faster than the other end
 * reads. One session that prints without end never gets this far ahead. Three
 * at once do: left alone they had a gigabyte waiting in the window within
 * seconds, most of which the terminals then threw away, and Control C had to
 * wait its turn behind it.
 */
const AHEAD_MOST = 1_000_000;
/** A shell that is held back goes on once the window is this close behind. */
const AHEAD_ENOUGH = 250_000;
/** How long a shell gets to exit on its own when the app quits. */
const STUBBORN_SHELL_MS = 800;
const GIVE_UP_MS = 2000;
/** A shell that has printed its prompt and then nothing for this long is ready to be typed into. */
const READY_QUIET_MS = 400;
/** A shell that never goes quiet is typed into anyway after this long; it reads it when it can. */
const READY_WAIT_MS = 8000;
/** How long an agent gets to start after it was asked to resume. */
const RESUME_GRACE_MS = 20_000;
/** The agent that keeps a record of its conversation by process. */
const RESUMABLE_AGENT = 'claude';
/** The agent whose conversation is told from its files. */
const CODEX = 'codex';
/** How often Codex's files are read again while a Codex is running. */
const CODEX_READ_MS = 10_000;
/** Typing any of these ends an offer: Enter, Control C, Control D, Control U. */
const ANSWERS_AN_OFFER = ['\r', '\u0003', '\u0004', '\u0015'];

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The terminal a shell is on, as ps names it, or null if that is not known.
 * node-pty knows it but does not say so in its types.
 */
function terminalOf(pty: IPty): string | null {
  return 'ptsName' in pty && typeof pty.ptsName === 'string' ? pty.ptsName : null;
}

/** The environment a session's shell starts with. */
function shellEnvironment() {
  // Electron's own switches must not leak into the programs the user runs.
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('ELECTRON_')),
  );
  return {
    ...inherited,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'longo',
  };
}

export interface SessionManagerOptions {
  /** Leaves a shell alone that does not end when asked to, so a QA run can see what quitting does then */
  sparesStubborn: boolean;
}

export function createSessionManager(
  events: SessionEvents,
  { sparesStubborn }: SessionManagerOptions = { sparesStubborn: false },
): SessionManager {
  const sessions = new Map<SessionId, LiveSession>();
  /** Called once the last session has gone, while the app is waiting to quit */
  let whenEmpty: (() => void) | null = null;
  /** True once the window has said it is listening */
  let attached = false;
  /** True once the app is quitting: sessions that end now are not forgotten */
  let closing = false;
  const shell = process.env['SHELL'] ?? '/bin/zsh';

  const flush = (session: LiveSession): void => {
    session.flushTimer = null;
    if (session.pending === '' || !attached) {
      return;
    }
    const data = session.pending;
    session.pending = '';
    events.onData(session.info.id, data);
    session.ahead += data.length;
    if (!session.heldBack && session.ahead > AHEAD_MOST) {
      session.heldBack = true;
      session.pty.pause();
    }
  };

  /** Lets a shell that was held back go on. */
  const letGo = (session: LiveSession): void => {
    if (session.heldBack) {
      session.heldBack = false;
      session.pty.resume();
    }
  };

  const remove = (id: SessionId): void => {
    const session = sessions.get(id);
    if (!session) {
      return;
    }
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
    }
    sessions.delete(id);
    if (!closing) {
      events.onEnd(id);
    }
    events.onChange();
    if (sessions.size === 0) {
      whenEmpty?.();
    }
  };

  /** Keeps the part of a session that outlives the app. */
  const save = (session: LiveSession): void => {
    const { id, groupId, givenName, cwd, createdAt, touchedAt } = session.info;
    const { conversation, running } = session;
    events.onSave({ id, groupId, givenName, cwd, createdAt, touchedAt, conversation, running });
  };

  /**
   * Types a command into a session's shell once the shell has started and gone
   * quiet. With `enter` it is run; without, it is left at the prompt.
   */
  const typeWhenReady = (session: LiveSession, command: string, enter: boolean): void => {
    let typed = false;
    let quiet: NodeJS.Timeout | null = null;
    const type = (): void => {
      if (typed) {
        return;
      }
      typed = true;
      if (quiet) {
        clearTimeout(quiet);
      }
      clearTimeout(waited);
      heard.dispose();
      if (sessions.get(session.info.id) === session && !closing) {
        session.pty.write(enter ? `${command}\r` : command);
      }
    };
    const heard = session.pty.onData(() => {
      if (quiet) {
        clearTimeout(quiet);
      }
      quiet = setTimeout(type, READY_QUIET_MS);
    });
    const waited = setTimeout(type, READY_WAIT_MS);
  };

  const start = (
    record: RestorableSession,
    size: TerminalSize | null,
    resumed: boolean,
  ): LiveSession => {
    // A login shell, so the session has the same PATH and setup as any other terminal.
    const pty = spawn(shell, ['-l'], {
      name: 'xterm-256color',
      cols: size && size.cols >= 2 ? size.cols : STARTING_SIZE.cols,
      rows: size && size.rows >= 1 ? size.rows : STARTING_SIZE.rows,
      cwd: record.cwd,
      env: shellEnvironment(),
    });
    const shellName = basename(shell);
    const { conversation, running, ...kept } = record;
    const session: LiveSession = {
      info: { ...kept, shellName, foreground: shellName, resumed, agentSays: null },
      conversation,
      // Kept as it was until the new shell has been looked at.
      running,
      runningFrom: '',
      command: '',
      offered: null,
      resumingUntil: 0,
      agentSeen: false,
      pty,
      lastSeenForeground: shellName,
      leaderPid: null,
      stirred: false,
      pending: '',
      ahead: 0,
      heldBack: false,
      flushTimer: null,
    };
    sessions.set(session.info.id, session);

    pty.onData((data) => {
      session.stirred = true;
      session.pending += data;
      session.flushTimer ??= setTimeout(() => flush(session), FLUSH_MS);
    });
    pty.onExit(() => {
      flush(session);
      remove(session.info.id);
    });

    save(session);
    events.onChange();
    return session;
  };

  /** The conversation each session's Codex holds, as last worked out, and for which Codexes. */
  let codexHeld = new Map<string, string | null>();
  let codexSeen = '';
  let codexReadAt = 0;

  /**
   * Which conversation the Codex in each session holds. Codex's files are only
   * read while one is running, and then only every few seconds.
   */
  const readCodexHeld = async (
    codexes: ReadonlyArray<{ session: LiveSession; leader: ForegroundProcess; folder: string }>,
  ): Promise<void> => {
    const seen = codexes.map(({ session, leader }) => `${session.info.id}:${leader.pid}`).join();
    if (seen === codexSeen && Date.now() - codexReadAt < CODEX_READ_MS) {
      return;
    }
    codexSeen = seen;
    codexReadAt = Date.now();
    if (codexes.length === 0) {
      codexHeld = new Map();
      return;
    }
    const starts = await readStartTimes(codexes.map(({ session }) => terminalOf(session.pty)));
    const running = codexes.flatMap(({ session, leader, folder }) => {
      const startedAt = starts.get(leader.pid);
      const named = namedConversation(leader.commandLine);
      return startedAt === undefined ? [] : [{ key: session.info.id, folder, startedAt, named }];
    });
    const earliest = Math.min(...running.map((codex) => codex.startedAt));
    const before = codexHeld;
    codexHeld = codexConversations(
      running,
      running.length === 0 ? [] : await readCodexThreads(earliest),
    );
    if ([...codexHeld].some(([id, conversation]) => (before.get(id) ?? null) !== conversation)) {
      events.onCodexConversation();
    }
  };

  /** What a session has in the foreground, as it would be typed again after a restart. */
  const whatRuns = (
    session: LiveSession,
    leader: ForegroundProcess | null,
    settled: boolean,
    starting: boolean,
    cwd: string,
  ): string | null => {
    if (leader === null || !settled) {
      return session.running;
    }
    const name = leader.name.toLocaleLowerCase();
    if (leader.name === session.info.shellName) {
      // An idle shell runs nothing, unless something is waiting at its prompt
      // for you, or is still on its way there.
      return starting ? session.running : session.offered;
    }
    const from = `${leader.pid} ${leader.commandLine}`;
    if (from !== session.runningFrom) {
      session.runningFrom = from;
      session.command = shortCommand(leader, (path) =>
        isFile(isAbsolute(path) ? path : join(cwd, path)),
      );
    }
    if (name === CODEX) {
      const held = codexHeld.get(session.info.id);
      const conversation = held === undefined ? namedConversation(leader.commandLine) : held;
      return codexResume(conversation, session.command);
    }
    if (name === RESUMABLE_AGENT) {
      // Started with a prompt too long to type again, it still has its options.
      return fitToType(session.command) ?? claudeStart(session.command);
    }
    return fitToType(session.command);
  };

  /** When every session's folder was last read. */
  let foldersReadAt = 0;

  const poll = async (): Promise<void> => {
    if (sessions.size === 0) {
      return;
    }
    const live = [...sessions.values()];
    // Noted before anything is read, so what a session prints meanwhile counts for the next check.
    const stirred = live.map((session) => {
      const was = session.stirred;
      session.stirred = false;
      return was;
    });
    const table = await readProcessTable(live.map((session) => terminalOf(session.pty)));
    const leaders = live.map((session) => foregroundProcessOf(session.pty.pid, table));
    const everyFolder = Date.now() - foldersReadAt >= FOLDERS_ANYWAY_MS;
    if (everyFolder) {
      foldersReadAt = Date.now();
    }
    const folders = await readWorkingFolders(
      live.flatMap((session, index) =>
        everyFolder ||
        folderMayHaveChanged({
          shellPid: session.pty.pid,
          leaderPid: leaders[index]?.pid ?? null,
          lastLeaderPid: session.leaderPid,
          stirred: stirred[index] ?? false,
        })
          ? [session.pty.pid]
          : [],
      ),
    );
    // What each session's agent is working on, and what it says it is doing,
    // read from the agent's own records.
    const conversations = await Promise.all(
      leaders.map(async (running) =>
        running?.name.toLocaleLowerCase() === RESUMABLE_AGENT
          ? { agent: true, ...(await readRunningCopy(running.pid)) }
          : { agent: false, conversation: null, activity: null },
      ),
    );
    await readCodexHeld(
      live.flatMap((session, index) => {
        const leader = leaders[index];
        const folder = folders.get(session.pty.pid) ?? session.info.cwd;
        return leader?.name.toLocaleLowerCase() === CODEX ? [{ session, leader, folder }] : [];
      }),
    ).catch((error: unknown) => log.warn('Could not read which conversation a Codex holds', error));
    if (closing) {
      return;
    }
    let changed = false;
    for (const [index, session] of live.entries()) {
      if (sessions.get(session.info.id) !== session) {
        continue;
      }
      const leader = leaders[index] ?? null;
      const seenNow = leader?.name ?? session.info.foreground;
      const foreground = settledForeground(
        session.info.foreground,
        session.lastSeenForeground,
        seenNow,
        session.info.shellName,
      );
      session.lastSeenForeground = seenNow;
      session.leaderPid = leader?.pid ?? null;
      const cwd = folders.get(session.pty.pid) ?? session.info.cwd;
      const found = conversations[index] ?? { agent: false, conversation: null, activity: null };
      // An agent the app resumes: Claude Code, by its own record, or Codex.
      const holdsAgent = found.agent || leader?.name.toLocaleLowerCase() === CODEX;
      // An agent that was asked to resume keeps its conversation while it starts,
      // and one whose records cannot be read keeps the one it was resumed with.
      const starting = !holdsAgent && Date.now() < session.resumingUntil;
      // So does one whose command is waiting at the prompt for you: with Resume
      // agents back on, the next restart runs it.
      const waiting = !holdsAgent && session.offered !== null;
      const conversation =
        starting || waiting || (found.agent && found.conversation === null)
          ? session.conversation
          : found.conversation;
      const running = whatRuns(session, leader, seenNow === foreground, starting, cwd);
      const moved = cwd !== session.info.cwd;
      const turned = conversation !== session.conversation || running !== session.running;
      session.agentSeen ||= holdsAgent;
      // A resumed agent that has gone, or never came, is not what this session holds any more.
      const resumed = session.info.resumed && (holdsAgent || (!session.agentSeen && starting));
      // A record that could not be read this once, or says something new, changes
      // nothing: the agent is still there, and was doing what it last said.
      const agentSays = found.agent ? (found.activity ?? session.info.agentSays) : null;
      if (
        foreground !== session.info.foreground ||
        moved ||
        resumed !== session.info.resumed ||
        agentSays !== session.info.agentSays
      ) {
        session.info = { ...session.info, foreground, cwd, resumed, agentSays };
        changed = true;
      }
      session.conversation = conversation;
      session.running = running;
      if (moved || turned) {
        save(session);
      }
    }
    if (changed) {
      events.onChange();
    }
  };

  /** True while a check is going on. One that takes long is not joined by the next. */
  let polling = false;
  const timer = setInterval(() => {
    if (polling) {
      return;
    }
    polling = true;
    poll()
      .catch((error: unknown) => log.warn('Could not read what sessions are running', error))
      .finally(() => {
        polling = false;
      });
  }, POLL_MS);
  timer.unref();

  return {
    list: () => [...sessions.values()].map((session) => session.info),

    // What a Codex holds is worked out apart from what Claude Code says it does.
    conversation: (id) => sessions.get(id)?.conversation ?? codexHeld.get(id) ?? null,

    create: (groupId, size, besideId) => {
      const beside = besideId === null ? undefined : sessions.get(besideId)?.info.cwd;
      const now = Date.now();
      return start(
        {
          id: randomUUID(),
          groupId,
          givenName: null,
          cwd: beside !== undefined && isFolder(beside) ? beside : homedir(),
          createdAt: now,
          // Starting a session is the first time it is touched.
          touchedAt: now,
          conversation: null,
          running: null,
        },
        size,
        false,
      ).info;
    },

    restore: (record, size, action) => {
      const session = start(record, size, action.run !== null);
      if (action.run !== null) {
        session.resumingUntil = Date.now() + RESUME_GRACE_MS;
        typeWhenReady(session, action.run, true);
      } else if (action.offer !== null) {
        session.offered = action.offer;
        typeWhenReady(session, action.offer, false);
      }
      return session.info;
    },

    attach: () => {
      attached = true;
      for (const session of sessions.values()) {
        // A window that has just opened has taken in all it was sent: nothing.
        session.ahead = 0;
        letGo(session);
        if (session.flushTimer) {
          clearTimeout(session.flushTimer);
        }
        flush(session);
      }
    },

    close: (id) => {
      sessions.get(id)?.pty.kill();
    },

    running: async (id) => {
      const session = sessions.get(id);
      if (!session) {
        return null;
      }
      const table = await readProcessTable([terminalOf(session.pty)]);
      const { shellName, foreground } = session.info;
      // If it cannot be read this once, what the last check found stands.
      const program = foregroundProcessOf(session.pty.pid, table)?.name ?? foreground;
      return program === shellName ? null : program;
    },

    write: (id, data) => {
      const session = sessions.get(id);
      if (!session) {
        return;
      }
      // Running the line that was offered, or clearing it, ends the offer. The
      // answers a terminal gives a program by itself hold none of these keys.
      if (session.offered !== null && ANSWERS_AN_OFFER.some((key) => data.includes(key))) {
        session.offered = null;
      }
      session.stirred = true;
      session.pty.write(data);
    },

    wrote: (id, count) => {
      const session = sessions.get(id);
      if (!session) {
        return;
      }
      session.ahead = Math.max(0, session.ahead - count);
      if (session.ahead < AHEAD_ENOUGH) {
        letGo(session);
      }
    },

    resize: (id, size) => {
      const session = sessions.get(id);
      if (!session || size.cols < 2 || size.rows < 1) {
        return;
      }
      try {
        session.pty.resize(size.cols, size.rows);
      } catch (error) {
        // As a shell ends its terminal is closed a moment before the session goes, and
        // that is when a split tells the pane that is left its new size.
        log.info('A shell that is ending was not told its size', { reason: String(error) });
      }
    },

    move: (id, groupId) => {
      const session = sessions.get(id);
      if (!session || session.info.groupId === groupId) {
        return;
      }
      session.info = { ...session.info, groupId };
      save(session);
      events.onChange();
    },

    moveMany: (ids, groupId) => {
      let moved = false;
      for (const id of ids) {
        const session = sessions.get(id);
        if (session && session.info.groupId !== groupId) {
          session.info = { ...session.info, groupId };
          save(session);
          moved = true;
        }
      }
      if (moved) {
        events.onChange();
      }
    },

    rename: (id, name) => {
      const session = sessions.get(id);
      const givenName = name === null ? null : tidySessionName(name);
      if (!session || session.info.givenName === givenName) {
        return;
      }
      session.info = { ...session.info, givenName };
      save(session);
      events.onChange();
    },

    touch: (ids, at) => {
      let touched = false;
      for (const id of ids) {
        const session = sessions.get(id);
        if (session && session.info.touchedAt < at) {
          session.info = { ...session.info, touchedAt: at };
          save(session);
          touched = true;
        }
      }
      if (touched) {
        events.onChange();
      }
    },

    age: (ms) => {
      for (const session of sessions.values()) {
        session.info = { ...session.info, touchedAt: session.info.touchedAt - ms };
        save(session);
      }
      events.onChange();
    },

    setGroupMembers: (groupId, ids) => {
      const members = new Set(ids);
      for (const session of sessions.values()) {
        const shouldBeIn = members.has(session.info.id);
        if (shouldBeIn && session.info.groupId !== groupId) {
          session.info = { ...session.info, groupId };
          save(session);
        } else if (!shouldBeIn && session.info.groupId === groupId) {
          session.info = { ...session.info, groupId: null };
          save(session);
        }
      }
      events.onChange();
    },

    releaseGroup: (groupId) => {
      const released: Array<SessionId> = [];
      for (const session of sessions.values()) {
        if (session.info.groupId !== groupId) {
          continue;
        }
        session.info = { ...session.info, groupId: null };
        save(session);
        released.push(session.info.id);
      }
      events.onChange();
      return released;
    },

    closeAll: () =>
      new Promise<number>((resolve) => {
        closing = true;
        clearInterval(timer);
        if (sessions.size === 0) {
          resolve(0);
          return;
        }
        const finish = (): void => resolve(sessions.size);
        whenEmpty = finish;
        for (const session of sessions.values()) {
          session.pty.kill();
        }
        // A shell that ignores the polite request is stopped outright, and quitting never waits for ever.
        setTimeout(() => {
          for (const session of sparesStubborn ? [] : sessions.values()) {
            session.pty.kill('SIGKILL');
          }
        }, STUBBORN_SHELL_MS);
        setTimeout(finish, GIVE_UP_MS);
      }),
  };
}
