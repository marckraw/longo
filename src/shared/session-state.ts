// Works out what a session is doing from the signals a terminal can see.
// It is a pure function of the previous status and one signal, so it can be
// tested without a terminal.
//
// An agent that puts a status glyph in the terminal title (Claude Code does:
// a spinner while it works, "✳" while it waits) is believed about whether it
// is working. Its output is not, because it redraws while it waits: a dot
// beside a pending command blinks for as long as a permission prompt is open.
// What it is waiting for is read off its screen: a prompt, an error, or nothing.
// Agents that say nothing in the title are judged by their output alone.
//
// A turn that is over is not always the end of the work: an agent can leave a
// command running behind it, or an agent of its own. The terminal cannot see
// that. Claude Code says it in the record it keeps of each running copy, and a
// session whose agent says so is in the background, not done.

export type SessionState = 'idle' | 'working' | 'needs-you' | 'background' | 'done' | 'failed';

export type TitleActivity = 'working' | 'waiting';

import { agentOf } from './agents.ts';

/**
 * What an agent's own record says it is doing: in a turn or otherwise occupied,
 * at rest, or at rest with a command it started still running.
 */
export type RecordActivity = 'busy' | 'idle' | 'left-running';

export interface SessionStatus {
  state: SessionState;
  /** When the session entered this state, in ms */
  since: number;
  /** True while a coding agent is the foreground program */
  agent: boolean;
  /** The agent's title for its conversation, or '' */
  topic: string;
  /** What the agent is asking when it needs you, or what went wrong when it failed, if it said */
  message: string;
  lastOutputAt: number;
  lastInputAt: number;
  /** What the title last said the program is doing, or null if it does not say */
  titleSays: TitleActivity | null;
  /** When the title last changed what it says */
  titleAt: number;
  /** True while the screen shows a prompt that is waiting for an answer */
  asking: boolean;
  /** The error the last turn on screen ended with, or '' */
  error: string;
  /** True if its screen showed a turn under way when it was last read */
  busy: boolean;
  /** When the agent last started working, or 0 if it has not worked since it started */
  workedAt: number;
  /** What the agent's own record last said it is doing, or null if it keeps none we can read */
  record: RecordActivity | null;
}

export type SessionSignal =
  /** The foreground program changed; `foreground` is its name */
  | { type: 'foreground'; foreground: string }
  /** What the agent's own record says it is doing, or null if that cannot be told */
  | { type: 'record'; says: RecordActivity | null }
  /** The running program set the terminal title */
  | { type: 'title'; title: string }
  /** The running program sent a notification, with its text if it gave one */
  | { type: 'notification'; message: string }
  /** What the screen shows now that output has paused. See session-screen.ts. */
  | { type: 'screen'; asking: boolean; error: string; busy: boolean }
  /** The session printed something */
  | { type: 'output' }
  /** You typed into the session */
  | { type: 'input' }
  /** Time passed */
  | { type: 'tick' };

/** Output this soon after a keypress is the echo of your typing, not the agent working. */
const ECHO_WINDOW_MS = 500;
/** An agent that has printed nothing for this long has stopped working. */
const QUIET_AFTER_MS = 2500;
/** How long to wait for the screen to say what a waiting agent is waiting for. */
const SCREEN_WAIT_MS = 1000;
/**
 * How long a record may go on saying "busy" after the title says the turn is
 * over before it is believed. The record is read every second and a half, so
 * for that long it may only be out of date.
 */
const RECORD_WAIT_MS = 3000;
/** What a row says when its agent ended in the middle of a turn. */
export const STOPPED_MESSAGE = 'Stopped while it was working';

export function isAgentProgram(foreground: string): boolean {
  return agentOf(foreground) !== null;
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
    titleAt: 0,
    asking: false,
    error: '',
    busy: false,
    workedAt: 0,
    record: null,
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

function enter(
  status: SessionStatus,
  state: SessionState,
  now: number,
  message = '',
): SessionStatus {
  if (status.state === state) {
    return status.message === message ? status : { ...status, message };
  }
  const workedAt = state === 'working' ? now : status.workedAt;
  return { ...status, state, since: now, message, workedAt };
}

/** True while the agent's record says a command it started is still running after its turn. */
export function hasLeftSomethingRunning(status: SessionStatus): boolean {
  return status.agent && status.record === 'left-running';
}

/**
 * True while a session's agent is in the middle of something: working, waiting
 * for your answer, or with something it started still running after its turn.
 */
export function midTurn(status: SessionStatus): boolean {
  return (
    status.agent &&
    (status.state === 'working' ||
      status.state === 'needs-you' ||
      status.state === 'background' ||
      // A turn that failed can still have left a command running behind it.
      hasLeftSomethingRunning(status))
  );
}

/** True once a record has said "busy" for long enough after the title said the turn was over. */
function busyBehindItsTurn(status: SessionStatus, now: number): boolean {
  return (
    status.record === 'busy' &&
    status.titleSays === 'waiting' &&
    now - status.titleAt >= RECORD_WAIT_MS
  );
}

/**
 * The state of an agent whose turn is over and that wants nothing: done, unless
 * its own record says something it started is still running. A record that says
 * "busy" when the turn has only just ended may be out of date, so a session that
 * was working goes on saying so until the record is read again, rather than
 * saying done and then taking it back.
 */
function finished(status: SessionStatus, now: number): SessionStatus {
  if (status.record === 'left-running' || busyBehindItsTurn(status, now)) {
    return enter(status, 'background', now);
  }
  const mayBeOutOfDate = status.record === 'busy' && status.titleSays === 'waiting';
  return mayBeOutOfDate && status.state === 'working' ? status : enter(status, 'done', now);
}

/** The state of an agent that is waiting, from what its screen shows. */
function atRest(status: SessionStatus, now: number): SessionStatus {
  if (status.asking) {
    // A notification may already have said what is wanted; keep its words.
    return enter(status, 'needs-you', now, status.state === 'needs-you' ? status.message : '');
  }
  if (status.error !== '') {
    return enter(status, 'failed', now, status.error);
  }
  return finished(status, now);
}

/**
 * What the agent's record says it is doing. It only moves a session between
 * done and in the background, or settles a turn that has just ended: a
 * question, an error and a turn under way all say more than it does.
 */
function onRecord(status: SessionStatus, says: RecordActivity | null, now: number): SessionStatus {
  if (says === status.record) {
    return status;
  }
  const told = { ...status, record: says };
  if (!status.agent) {
    return told;
  }
  if (status.state === 'done' || status.state === 'background') {
    return finished(told, now);
  }
  // A turn that ended while the record still said "busy": the screen has had its say.
  const held =
    status.state === 'working' &&
    status.titleSays === 'waiting' &&
    now - status.titleAt >= SCREEN_WAIT_MS;
  return held ? atRest(told, now) : told;
}

function onForeground(status: SessionStatus, foreground: string, now: number): SessionStatus {
  const agent = isAgentProgram(foreground);
  if (agent === status.agent) {
    return status;
  }
  if (!agent) {
    const left = {
      ...status,
      agent,
      topic: '',
      titleSays: null,
      workedAt: 0,
      record: null,
      busy: false,
    };
    // An agent clears its title when it exits. One that went with its spinner
    // still standing was killed or crashed in the middle of a turn.
    return status.titleSays === 'working'
      ? { ...left, state: 'failed', since: now, message: STOPPED_MESSAGE }
      : { ...left, state: 'idle', since: now, message: '' };
  }
  // The title and the screen may already have said what the agent is doing.
  // One that has said nothing has just started, and is ready and waiting.
  const started = { ...status, agent, state: 'idle' as const, message: '' };
  // One that says nothing in its title may already have a turn's line on screen.
  const midTurn =
    status.titleSays === 'working' || (status.titleSays === null && status.busy && !status.asking);
  return midTurn ? enter(started, 'working', now) : atRest(started, now);
}

function onTitle(status: SessionStatus, title: string, now: number): SessionStatus {
  const titleSays = activityFromTitle(title);
  // An agent that is working keeps its spinner in the title, and clears the
  // title when it exits. Any other title in between is somebody else's: most
  // likely the shell's, back at its prompt because the agent has just died.
  // The spinner is left standing, so that its end is seen for what it was.
  if (status.agent && status.titleSays === 'working' && titleSays === null && title.trim() !== '') {
    return status;
  }
  // A title with a status glyph is an agent's, even before the agent has been
  // noticed: one that resumes a conversation names it the moment it starts.
  // It is kept, so the row is named for it once the agent is known.
  const fromAgent = status.agent || titleSays !== null;
  const topic = fromAgent ? topicFromTitle(title) : '';
  if (titleSays === status.titleSays && topic === status.topic) {
    return status;
  }
  const titled = {
    ...status,
    topic,
    titleSays,
    titleAt: titleSays === status.titleSays ? status.titleAt : now,
  };
  if (titleSays !== 'working') {
    // Waiting, but for what? The screen says, a moment from now.
    return titled;
  }
  // What the screen showed belongs to the turn before this one.
  const fresh = { ...titled, asking: false, error: '' };
  return status.agent ? enter(fresh, 'working', now) : fresh;
}

function onScreen(
  status: SessionStatus,
  screen: { asking: boolean; error: string; busy: boolean },
  now: number,
): SessionStatus {
  // A working agent's output can happen to look like a prompt or an error.
  if (status.titleSays === 'working') {
    return status;
  }
  const settling = status.state === 'working' && status.titleSays === 'waiting';
  const same =
    status.asking === screen.asking && status.error === screen.error && status.busy === screen.busy;
  if (same && !settling) {
    return status;
  }
  const seen = { ...status, asking: screen.asking, error: screen.error, busy: screen.busy };
  if (!status.agent) {
    // Remembered, so an agent that is noticed a moment after it starts is placed right.
    return seen;
  }
  if (status.titleSays === null) {
    // An agent that says nothing in its title: a prompt is read off its screen,
    // and so is the line it keeps while a turn is under way.
    if (screen.asking) {
      return atRest(seen, now);
    }
    if (status.asking && status.state === 'needs-you') {
      return screen.busy ? enter(seen, 'working', now) : finished(seen, now);
    }
    // A question asked by a notification stays a question while the agent redraws around it.
    return screen.busy && status.state !== 'needs-you' ? enter(seen, 'working', now) : seen;
  }
  // Asked by a notification, with no prompt we recognise: the screen cannot say it is over.
  if (status.state === 'needs-you' && !status.asking && !screen.asking) {
    return seen;
  }
  return atRest(seen, now);
}

function onOutput(status: SessionStatus, now: number): SessionStatus {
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

function onInput(status: SessionStatus, now: number): SessionStatus {
  const typed = { ...status, lastInputAt: now };
  // Typing at the shell an agent died in is taking note of it.
  if (status.state === 'failed' && !status.agent) {
    return enter(typed, 'idle', now);
  }
  // Answering ends "needs you", but moving around inside a prompt that is
  // still on screen is not an answer yet.
  return status.state === 'needs-you' && !status.asking ? finished(typed, now) : typed;
}

function onTick(status: SessionStatus, now: number): SessionStatus {
  // Done, but the record has gone on saying "busy": something it started is still going.
  if (status.agent && status.state === 'done' && busyBehindItsTurn(status, now)) {
    return enter(status, 'background', now);
  }
  if (status.state !== 'working' || status.titleSays === 'working') {
    return status;
  }
  if (status.titleSays === 'waiting') {
    // The screen never said what the agent is waiting for, so: nothing.
    return now - status.titleAt >= SCREEN_WAIT_MS ? atRest(status, now) : status;
  }
  // Going quiet ends the work of an agent that does not say so itself, unless
  // its screen still shows the turn under way: Codex prints nothing while it
  // waits on a long tool.
  if (status.busy) {
    return status;
  }
  return now - status.lastOutputAt >= QUIET_AFTER_MS ? finished(status, now) : status;
}

export function reduceStatus(
  status: SessionStatus,
  signal: SessionSignal,
  now: number,
): SessionStatus {
  switch (signal.type) {
    case 'foreground':
      return onForeground(status, signal.foreground, now);
    case 'record':
      return onRecord(status, signal.says, now);
    case 'title':
      return onTitle(status, signal.title, now);
    case 'screen':
      return onScreen(status, signal, now);
    case 'notification': {
      const message = signal.message.trim();
      if (!status.agent || isIdleNotice(message)) {
        return status;
      }
      return enter(status, 'needs-you', now, message);
    }
    case 'input':
      return onInput(status, now);
    case 'output':
      return onOutput(status, now);
    case 'tick':
      return onTick(status, now);
  }
}
