// Runs the shells. One session is one shell process with its terminal.

import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { spawn } from 'node-pty';
import type { IPty } from 'node-pty';
import type { TerminalSize } from '@shared/ipc.ts';
import { tidySessionName } from '@shared/session-labels.ts';
import type { GroupId, SessionId, SessionInfo } from '@shared/types.ts';
import { log } from '../logger.ts';
import {
  foregroundOf,
  readProcessTable,
  readWorkingFolders,
  settledForeground,
} from './foreground.ts';

interface LiveSession {
  info: SessionInfo;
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
}

export interface SessionManager {
  list: () => Array<SessionInfo>;
  /** Starts a shell. Without a size it starts at 100 by 30 and is resized once it is shown. */
  create: (groupId: GroupId | null, size: TerminalSize | null) => SessionInfo;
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
   * is already shutting down crashes the shell bridge.
   */
  closeAll: () => Promise<void>;
}

const POLL_MS = 1500;
/** Output is gathered for this long before it is sent, so a busy program does not flood the window. */
const FLUSH_MS = 6;
/** How long a shell gets to exit on its own when the app quits. */
const STUBBORN_SHELL_MS = 800;
const GIVE_UP_MS = 2000;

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
    TERM_PROGRAM: 'terminal-app',
  };
}

export function createSessionManager(events: SessionEvents): SessionManager {
  const sessions = new Map<SessionId, LiveSession>();
  /** Called once the last session has gone, while the app is waiting to quit */
  let whenEmpty: (() => void) | null = null;
  const shell = process.env['SHELL'] ?? '/bin/zsh';

  const flush = (session: LiveSession): void => {
    session.flushTimer = null;
    if (session.pending === '') {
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
    events.onChange();
    if (sessions.size === 0) {
      whenEmpty?.();
    }
  };

  const poll = async (): Promise<void> => {
    if (sessions.size === 0) {
      return;
    }
    const pids = [...sessions.values()].map((session) => session.pty.pid);
    const [table, folders] = await Promise.all([readProcessTable(), readWorkingFolders(pids)]);
    let changed = false;
    for (const session of sessions.values()) {
      const seenNow = foregroundOf(session.pty.pid, table) ?? session.info.foreground;
      const foreground = settledForeground(
        session.info.foreground,
        session.lastSeenForeground,
        seenNow,
        session.info.shellName,
      );
      session.lastSeenForeground = seenNow;
      const cwd = folders.get(session.pty.pid) ?? session.info.cwd;
      if (foreground !== session.info.foreground || cwd !== session.info.cwd) {
        session.info = { ...session.info, foreground, cwd };
        changed = true;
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

    create: (groupId, size) => {
      const cwd = homedir();
      // A login shell, so the session has the same PATH and setup as any other terminal.
      const pty = spawn(shell, ['-l'], {
        name: 'xterm-256color',
        cols: size && size.cols >= 2 ? size.cols : 100,
        rows: size && size.rows >= 1 ? size.rows : 30,
        cwd,
        env: shellEnvironment(),
      });
      const shellName = basename(shell);
      const session: LiveSession = {
        info: {
          id: randomUUID(),
          groupId,
          givenName: null,
          shellName,
          foreground: shellName,
          cwd,
          createdAt: Date.now(),
        },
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

      events.onChange();
      return session.info;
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
      events.onChange();
    },

    rename: (id, name) => {
      const session = sessions.get(id);
      const givenName = name === null ? null : tidySessionName(name);
      if (!session || session.info.givenName === givenName) {
        return;
      }
      session.info = { ...session.info, givenName };
      events.onChange();
    },

    setGroupMembers: (groupId, ids) => {
      const members = new Set(ids);
      for (const session of sessions.values()) {
        const shouldBeIn = members.has(session.info.id);
        if (shouldBeIn && session.info.groupId !== groupId) {
          session.info = { ...session.info, groupId };
        } else if (!shouldBeIn && session.info.groupId === groupId) {
          session.info = { ...session.info, groupId: null };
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
        released.push(session.info.id);
      }
      events.onChange();
      return released;
    },

    closeAll: () =>
      new Promise<void>((resolve) => {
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
