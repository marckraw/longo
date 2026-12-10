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

/** An agent session is named for its topic, a shell session for what it is running. */
export function sessionName(info: SessionInfo, status: SessionStatus): string {
  if (status.agent && status.topic !== '') {
    return status.topic;
  }
  return info.foreground === '' ? info.shellName : info.foreground;
}

export function sessionDetail(
  info: SessionInfo,
  status: SessionStatus,
  now: number,
  home: string,
): string {
  const folder = shortFolder(info.cwd, home);
  if (!status.agent) {
    return info.foreground === info.shellName ? `Idle in ${folder}` : `Running in ${folder}`;
  }
  const elapsed = now - status.since;
  switch (status.state) {
    case 'working':
      return `Working, ${duration(elapsed)}`;
    case 'needs-you':
      return status.message === '' ? 'Waiting for your answer' : status.message;
    case 'failed':
      return `Stopped ${duration(elapsed)} ago`;
    case 'done':
    case 'idle':
      // An agent that has not printed anything yet has only just started.
      return status.lastOutputAt === 0 ? `Ready in ${folder}` : `Done ${duration(elapsed)} ago`;
  }
}
