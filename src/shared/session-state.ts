// Works out what a session is doing from the signals a terminal can see.
// It is a pure function of the previous status and one signal, so it can be
// tested without a terminal.

export type SessionState = 'idle' | 'working' | 'needs-you' | 'done' | 'failed';

export interface SessionStatus {
  state: SessionState;
  /** When the session entered this state, in ms */
  since: number;
  /** True while a coding agent is the foreground program */
  agent: boolean;
  /** The agent's title for its conversation, or '' */
  topic: string;
  /** What the agent is asking, when it needs you and said so */
  message: string;
  lastOutputAt: number;
  lastInputAt: number;
}

export type SessionSignal =
  /** The foreground program changed; `foreground` is its name */
  | { type: 'foreground'; foreground: string }
  /** The running program set the terminal title */
  | { type: 'title'; title: string }
  /** The running program sent a notification, with its text if it gave one */
  | { type: 'notification'; message: string }
  /** The session printed something */
  | { type: 'output' }
  /** You typed into the session */
  | { type: 'input' }
  /** Time passed */
  | { type: 'tick' };

const AGENT_PROGRAMS = new Set(['claude', 'codex', 'gemini', 'opencode', 'aider', 'amp', 'goose']);

/** Output this soon after a keypress is the echo of your typing, not the agent working. */
const ECHO_WINDOW_MS = 500;
/** An agent that has printed nothing for this long has stopped working. */
const QUIET_AFTER_MS = 2500;

export function isAgentProgram(foreground: string): boolean {
  return AGENT_PROGRAMS.has(foreground.toLocaleLowerCase());
}

export function initialStatus(now: number): SessionStatus {
  return {
    state: 'idle',
    since: now,
    agent: false,
    topic: '',
    message: '',
    lastOutputAt: 0,
    lastInputAt: 0,
  };
}

/**
 * A title often starts with a status glyph and a space ("✳ Graph view").
 * The topic is the title without it.
 */
export function topicFromTitle(title: string): string {
  const trimmed = title.trim();
  const match = /^[^\p{L}\p{N}]+\s+(?<rest>.+)$/u.exec(trimmed);
  return match?.groups?.['rest'] ?? trimmed;
}

function enter(status: SessionStatus, state: SessionState, now: number): SessionStatus {
  if (status.state === state) {
    return status;
  }
  return { ...status, state, since: now, message: state === 'needs-you' ? status.message : '' };
}

export function reduceStatus(
  status: SessionStatus,
  signal: SessionSignal,
  now: number,
): SessionStatus {
  switch (signal.type) {
    case 'foreground': {
      const agent = isAgentProgram(signal.foreground);
      if (agent === status.agent) {
        return status;
      }
      // An agent that has just started is ready and waiting; a shell is idle.
      const next = { ...status, agent, topic: agent ? status.topic : '', message: '' };
      return { ...next, state: agent ? 'done' : 'idle', since: now };
    }
    case 'title': {
      if (!status.agent) {
        return status;
      }
      return { ...status, topic: topicFromTitle(signal.title) };
    }
    case 'notification': {
      if (!status.agent) {
        return status;
      }
      return { ...status, state: 'needs-you', since: now, message: signal.message.trim() };
    }
    case 'input': {
      const typed = { ...status, lastInputAt: now };
      // Answering is what ends "needs you".
      return status.state === 'needs-you' ? enter(typed, 'done', now) : typed;
    }
    case 'output': {
      const printed = { ...status, lastOutputAt: now };
      if (!status.agent) {
        return printed;
      }
      if (now - status.lastInputAt < ECHO_WINDOW_MS) {
        return printed;
      }
      // A question stays a question while the agent redraws around it.
      if (status.state === 'needs-you') {
        return printed;
      }
      return enter(printed, 'working', now);
    }
    case 'tick': {
      if (status.state !== 'working') {
        return status;
      }
      return now - status.lastOutputAt >= QUIET_AFTER_MS ? enter(status, 'done', now) : status;
    }
  }
}
