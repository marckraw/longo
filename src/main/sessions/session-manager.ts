// Runs the shells. One session is one shell process with its terminal.

import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { spawn } from 'node-pty';
import type { IPty } from 'node-pty';
import { STARTING_SIZE } from '@shared/ipc.ts';
import type { TerminalSize } from '@shared/ipc.ts';
import { tidySessionName } from '@shared/session-labels.ts';
import type { RestorableSession } from '@shared/session-restore.ts';
import type { GroupId, SessionId, SessionInfo } from '@shared/types.ts';
import { log } from '../logger.ts';
import { readRunningCopy } from './claude-conversations.ts';
import {
  foregroundProcessOf,
  readProcessTable,
  readWorkingFolders,
  settledForeground,
} from './foreground.ts';

interface LiveSession {
  info: SessionInfo;
  /** The conversation its agent holds, as far as is known, or null with no agent running */
  conversation: string | null;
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
  /** Output waiting to be sent to the window in one message */
  pending: string;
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
   * shell. `run` is typed into that shell once it is ready, to resume its agent.
   */
  restore: (
    session: RestorableSession,
    size: TerminalSize | null,
    run: string | null,
  ) => SessionInfo;
  /**
   * Says the window is listening. Until then what the sessions print is held
   * back, so that nothing a shell says while the window loads is lost.
   */
  attach: () => void;
  close: (id: SessionId) => void;
  write: (id: SessionId, data: string) => void;
  resize: (id: SessionId, size: TerminalSize) => void;
  /** Puts a session in a group, or in none */
  move: (id: SessionId, groupId: GroupId | null) => void;
  /** Gives a session a name that stays, or with null goes back to naming it automatically */
  rename: (id: SessionId, name: string | null) => void;
  /** Makes `ids` exactly the sessions of the group; any other session it held becomes ungrouped */
  setGroupMembers: (groupId: GroupId, ids: Array<SessionId>) => void;
  /** The sessions in a group, and ungroups them */
  releaseGroup: (groupId: GroupId) => Array<SessionId>;
  /**
   * Ends every session and resolves once their shells have gone. The app must
   * wait for this before it quits: a shell that reports its exit while the app
   * is already shutting down crashes the shell bridge. Sessions ended this way
   * stay saved, so they come back when the app next starts.
   */
  closeAll: () => Promise<void>;
}

const POLL_MS = 1500;
/** Output is gathered for this long before it is sent, so a busy program does not flood the window. */
const FLUSH_MS = 6;
/** How long a shell gets to exit on its own when the app quits. */
const STUBBORN_SHELL_MS = 800;
const GIVE_UP_MS = 2000;
/** A shell that has printed its prompt and then nothing for this long is ready to be typed into. */
const READY_QUIET_MS = 400;
/** A shell that never goes quiet is typed into anyway after this long; it reads it when it can. */
const READY_WAIT_MS = 8000;
/** How long an agent gets to start after it was asked to resume. */
const RESUME_GRACE_MS = 20_000;
/** The one agent whose conversations can be told and resumed, for now. */
const RESUMABLE_AGENT = 'claude';

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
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

export function createSessionManager(events: SessionEvents): SessionManager {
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
    const { id, groupId, givenName, cwd, createdAt } = session.info;
    events.onSave({ id, groupId, givenName, cwd, createdAt, conversation: session.conversation });
  };

  /** Types a command into a session's shell once the shell has started and gone quiet. */
  const typeWhenReady = (session: LiveSession, command: string): void => {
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
        session.pty.write(`${command}\r`);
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
    const { conversation, ...kept } = record;
    const session: LiveSession = {
      info: { ...kept, shellName, foreground: shellName, resumed, agentSays: null },
      conversation,
      resumingUntil: 0,
      agentSeen: false,
      pty,
      lastSeenForeground: shellName,
      pending: '',
      flushTimer: null,
    };
    sessions.set(session.info.id, session);

    pty.onData((data) => {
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

  const poll = async (): Promise<void> => {
    if (sessions.size === 0) {
      return;
    }
    const live = [...sessions.values()];
    const pids = live.map((session) => session.pty.pid);
    const [table, folders] = await Promise.all([readProcessTable(), readWorkingFolders(pids)]);
    // What each session's agent is working on, and what it says it is doing,
    // read from the agent's own records.
    const conversations = await Promise.all(
      live.map(async (session) => {
        const running = foregroundProcessOf(session.pty.pid, table);
        return running?.name.toLocaleLowerCase() === RESUMABLE_AGENT
          ? { agent: true, ...(await readRunningCopy(running.pid)) }
          : { agent: false, conversation: null, activity: null };
      }),
    );
    if (closing) {
      return;
    }
    let changed = false;
    for (const [index, session] of live.entries()) {
      if (sessions.get(session.info.id) !== session) {
        continue;
      }
      const seenNow = foregroundProcessOf(session.pty.pid, table)?.name ?? session.info.foreground;
      const foreground = settledForeground(
        session.info.foreground,
        session.lastSeenForeground,
        seenNow,
        session.info.shellName,
      );
      session.lastSeenForeground = seenNow;
      const cwd = folders.get(session.pty.pid) ?? session.info.cwd;
      const found = conversations[index] ?? { agent: false, conversation: null, activity: null };
      // An agent that was asked to resume keeps its conversation while it starts,
      // and one whose records cannot be read keeps the one it was resumed with.
      const starting = !found.agent && Date.now() < session.resumingUntil;
      const conversation =
        starting || (found.agent && found.conversation === null)
          ? session.conversation
          : found.conversation;
      const moved = cwd !== session.info.cwd;
      const turned = conversation !== session.conversation;
      session.agentSeen ||= found.agent;
      // A resumed agent that has gone, or never came, is not what this session holds any more.
      const resumed = session.info.resumed && (found.agent || (!session.agentSeen && starting));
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
      if (moved || turned) {
        save(session);
      }
    }
    if (changed) {
      events.onChange();
    }
  };

  const timer = setInterval(() => {
    poll().catch((error: unknown) => log.warn('Could not read what sessions are running', error));
  }, POLL_MS);
  timer.unref();

  return {
    list: () => [...sessions.values()].map((session) => session.info),

    conversation: (id) => sessions.get(id)?.conversation ?? null,

    create: (groupId, size, besideId) => {
      const beside = besideId === null ? undefined : sessions.get(besideId)?.info.cwd;
      return start(
        {
          id: randomUUID(),
          groupId,
          givenName: null,
          cwd: beside !== undefined && isFolder(beside) ? beside : homedir(),
          createdAt: Date.now(),
          conversation: null,
        },
        size,
        false,
      ).info;
    },

    restore: (record, size, run) => {
      const session = start(record, size, run !== null);
      if (run !== null) {
        session.resumingUntil = Date.now() + RESUME_GRACE_MS;
        typeWhenReady(session, run);
      }
      return session.info;
    },

    attach: () => {
      attached = true;
      for (const session of sessions.values()) {
        if (session.flushTimer) {
          clearTimeout(session.flushTimer);
        }
        flush(session);
      }
    },

    close: (id) => {
      sessions.get(id)?.pty.kill();
    },

    write: (id, data) => {
      sessions.get(id)?.pty.write(data);
    },

    resize: (id, size) => {
      const session = sessions.get(id);
      if (!session || size.cols < 2 || size.rows < 1) {
        return;
      }
      session.pty.resize(size.cols, size.rows);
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
      new Promise<void>((resolve) => {
        closing = true;
        clearInterval(timer);
        if (sessions.size === 0) {
          resolve();
          return;
        }
        whenEmpty = resolve;
        for (const session of sessions.values()) {
          session.pty.kill();
        }
        // A shell that ignores the polite request is stopped outright, and quitting never waits for ever.
        setTimeout(() => {
          for (const session of sessions.values()) {
            session.pty.kill('SIGKILL');
          }
        }, STUBBORN_SHELL_MS);
        setTimeout(resolve, GIVE_UP_MS);
      }),
  };
}
