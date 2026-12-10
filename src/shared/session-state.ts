// Works out what a session is doing from the signals a terminal can see.
// It is a pure function of the previous status and one signal, so it can be
// tested without a terminal.
//
// An agent that puts a status glyph in the terminal title (Claude Code does:
// a spinner while it works, "✳" while it waits) is believed about whether it
// is working. Its output is not, because it redraws while it waits: a dot
// beside a pending command blinks for as long as a permission prompt is open.
// Agents that say nothing in the title are judged by their output alone.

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
  /** What the title last said the program is doing, or null if it does not say */
  titleSays: TitleActivity | null;
  /** True while the screen shows a prompt that is waiting for an answer */
  asking: boolean;
}

export type TitleActivity = 'working' | 'waiting';

export type SessionSignal =
  /** The foreground program changed; `foreground` is its name */
  | { type: 'foreground'; foreground: string }
  /** The running program set the terminal title */
  | { type: 'title'; title: string }
  /** The running program sent a notification, with its text if it gave one */
  | { type: 'notification'; message: string }
  /** A prompt waiting for an answer appeared on the screen, or went away */
  | { type: 'asking'; asking: boolean }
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
    titleSays: null,
    asking: false,
  };
}

const WAITING_GLYPHS = new Set(['✳']);
const SPINNER_GLYPHS = new Set(['◐', '◑', '◒', '◓']);
const BRAILLE_FIRST = 0x28_00;
const BRAILLE_LAST = 0x28_ff;

/** What a title's leading status glyph says the program is doing, or null if it has none we know. */
export function activityFromTitle(title: string): TitleActivity | null {
  const match = /^(?<glyphs>[^\p{L}\p{N}\s]+)\s/u.exec(title.trim());
  const [glyph] = Array.from(match?.groups?.['glyphs'] ?? '');
  if (glyph === undefined) {
    return null;
  }
  if (WAITING_GLYPHS.has(glyph)) {
    return 'waiting';
  }
  const code = glyph.codePointAt(0) ?? 0;
  // Spinners are drawn with quarter circles or with braille dots.
  const spinning = SPINNER_GLYPHS.has(glyph) || (code >= BRAILLE_FIRST && code <= BRAILLE_LAST);
  return spinning ? 'working' : null;
}

/** How many of the last lines on screen are looked at for a prompt's footer. */
export const ASKING_LINES = 2;

/**
 * True if the bottom of the screen is a prompt waiting for an answer. Claude
 * Code's prompts (permission, a question, a plan to approve) all end in a line
 * of key hints that offers "esc to cancel". `bottomLines` are the last
 * non-empty lines on screen.
 */
export function screenAsks(bottomLines: ReadonlyArray<string>): boolean {
  return bottomLines.slice(0, ASKING_LINES).some((line) => /\besc to cancel\b/i.test(line));
}

/** A notice that the agent has finished and is waiting for the next prompt is not a question. */
function isIdleNotice(message: string): boolean {
  return /waiting for your input/i.test(message);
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
      const next = { ...status, agent, topic: agent ? status.topic : '', message: '' };
      if (!agent) {
        return { ...next, state: 'idle', since: now };
      }
      // The title and the screen may already have said what the agent is doing.
      // One that has said nothing has just started, and is ready and waiting.
      if (status.titleSays === 'working') {
        return { ...next, state: 'working', since: now };
      }
      return { ...next, state: status.asking ? 'needs-you' : 'done', since: now };
    }
    case 'title': {
      const titleSays = activityFromTitle(signal.title);
      if (!status.agent) {
        // Remembered, so an agent that is noticed a moment after it starts is placed right.
        return status.titleSays === titleSays ? status : { ...status, titleSays };
      }
      const titled = { ...status, titleSays, topic: topicFromTitle(signal.title) };
      if (titleSays === 'working') {
        return enter(titled, 'working', now);
      }
      if (titleSays === 'waiting' && status.state !== 'needs-you') {
        return enter(titled, status.asking ? 'needs-you' : 'done', now);
      }
      return titled;
    }
    case 'asking': {
      if (status.asking === signal.asking) {
        return status;
      }
      const seen = { ...status, asking: signal.asking };
      // A working agent's output can happen to end in the same words as a prompt.
      if (!status.agent || status.titleSays === 'working') {
        return seen;
      }
      if (signal.asking) {
        return enter(seen, 'needs-you', now);
      }
      return status.state === 'needs-you' ? enter(seen, 'done', now) : seen;
    }
    case 'notification': {
      const message = signal.message.trim();
      if (!status.agent || isIdleNotice(message)) {
        return status;
      }
      const since = status.state === 'needs-you' ? status.since : now;
      return { ...status, state: 'needs-you', since, message };
    }
    case 'input': {
      const typed = { ...status, lastInputAt: now };
      // Answering ends "needs you", but moving around inside a prompt that is
      // still on screen is not an answer yet.
      return status.state === 'needs-you' && !status.asking ? enter(typed, 'done', now) : typed;
    }
    case 'output': {
      const printed = { ...status, lastOutputAt: now };
      // An agent whose title says what it is doing redraws while it waits, so its
      // output says nothing more.
      if (!status.agent || status.titleSays !== null) {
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
      // Going quiet only ends the work of an agent that does not say so itself.
      if (status.state !== 'working' || status.titleSays === 'working') {
        return status;
      }
      return now - status.lastOutputAt >= QUIET_AFTER_MS ? enter(status, 'done', now) : status;
    }
  }
}
