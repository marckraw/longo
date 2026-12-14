// The two lines of a session's row: its name and what it is doing right now.

import type { SessionStatus } from './session-state.ts';
import type { SessionInfo } from './types.ts';

/** "2 min", "40 s": how long something has been going on. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) {
    return `${seconds} s`;
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  return `${Math.round(minutes / 60)} h`;
}

/** A folder with the home folder written as ~. */
export function shortFolder(folder: string, home: string): string {
  if (folder === home) {
    return '~';
  }
  return folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}

/** The longest name a session can be given. */
export const SESSION_NAME_MAX = 60;

/** A name as typed, made fit to keep: null if nothing is left of it. */
export function tidySessionName(typed: string): string | null {
  const tidy = typed.replaceAll(/\s+/g, ' ').trim().slice(0, SESSION_NAME_MAX).trim();
  return tidy === '' ? null : tidy;
}

/** The name a session has when you have not given it one: its topic, or what it is running. */
export function automaticSessionName(info: SessionInfo, status: SessionStatus): string {
  if (status.agent && status.topic !== '') {
    return status.topic;
  }
  return info.foreground === '' ? info.shellName : info.foreground;
}

/** A name you gave a session stays. Otherwise it is named automatically. */
export function sessionName(info: SessionInfo, status: SessionStatus): string {
  return info.givenName ?? automaticSessionName(info, status);
}

export function sessionDetail(
  info: SessionInfo,
  status: SessionStatus,
  now: number,
  home: string,
): string {
  const folder = shortFolder(info.cwd, home);
  const elapsed = now - status.since;
  // An agent that died leaves its shell behind, and the row keeps saying so.
  if (status.state === 'failed') {
    return status.message === '' ? `Stopped ${duration(elapsed)} ago` : status.message;
  }
  if (!status.agent) {
    if (info.foreground === info.shellName) {
      return `Idle in ${folder}`;
    }
    // A session you named no longer says what it runs in its name, so its detail does.
    return info.givenName === null
      ? `Running in ${folder}`
      : `Running ${info.foreground} in ${folder}`;
  }
  switch (status.state) {
    case 'working':
      return `Working, ${duration(elapsed)}`;
    case 'needs-you':
      return status.message === '' ? 'Waiting for your answer' : status.message;
    case 'background':
      // Its turn is over, but something it started is still running.
      return `Running in the background, ${duration(elapsed)}`;
    case 'done':
    case 'idle':
      // An agent the app started again after a restart has resumed, not finished, until its next turn.
      if (info.resumed && status.workedAt === 0) {
        return `Resumed in ${folder}`;
      }
      // An agent that has not printed anything yet has only just started.
      return status.lastOutputAt === 0 ? `Ready in ${folder}` : `Done ${duration(elapsed)} ago`;
  }
}
