// One xterm.js terminal per session, kept alive for as long as the session
// lives. Only the selected one is on screen; the others keep receiving output,
// so switching back shows exactly what happened meanwhile.

import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import { readScreen } from '@shared/session-screen.ts';
import type { ScreenReading } from '@shared/session-screen.ts';
import type { SessionSignal } from '@shared/session-state.ts';
import type { Appearance, SessionId } from '@shared/types.ts';
import { terminalTheme } from './terminal-theme.ts';

interface Entry {
  terminal: Terminal;
  fit: FitAddon;
  /** The element xterm draws into; it is moved in and out of the pane */
  element: HTMLDivElement;
  opened: boolean;
  lastOutputSignal: number;
  /** What the screen showed when it was last reported */
  reading: ScreenReading;
  /** True if the title has changed since the screen was last reported */
  titleChanged: boolean;
  /** The pending look at the screen, if output has arrived since the last one */
  screenCheck: ReturnType<typeof setTimeout> | null;
}

export interface TerminalHooks {
  write: (id: SessionId, data: string) => void;
  resize: (id: SessionId, cols: number, rows: number) => void;
  signal: (id: SessionId, signal: SessionSignal) => void;
}

const FONT = "'JetBrains Mono Variable', ui-monospace, monospace";
/** How often, at most, output is reported as a sign of work. */
const OUTPUT_SIGNAL_MS = 250;
/** How long output has to pause before the screen is read. */
const SCREEN_CHECK_MS = 120;
/** What a terminal sends when it gains or loses focus, for programs that ask to be told. */
const FOCUS_REPORTS = new Set(['\u001B[I', '\u001B[O']);

const entries = new Map<SessionId, Entry>();
/** The size of the terminal that was fitted to the pane last, for starting new sessions at it. */
let paneSize: { cols: number; rows: number } | null = null;
let appearance: Appearance = 'dark';
let hooks: TerminalHooks | null = null;

export function connectTerminals(connected: TerminalHooks): void {
  hooks = connected;
}

/** "notify;title;body" is what OSC 777 carries; the body is the part worth showing. */
function notificationText(payload: string): string {
  const [kind, title = '', ...body] = payload.split(';');
  if (kind !== 'notify') {
    return '';
  }
  return body.length > 0 ? body.join(';') : title;
}

function create(id: SessionId): Entry {
  const terminal = new Terminal({
    // Starting at the pane's size means the shell is not resized the moment it is shown.
    ...paneSize,
    fontFamily: FONT,
    fontSize: 13,
    lineHeight: 1.6,
    cursorBlink: true,
    scrollback: 10_000,
    theme: terminalTheme(appearance),
    // Option keeps typing letters such as ą and ę; it is not turned into a Meta key.
    macOptionIsMeta: false,
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  const element = document.createElement('div');
  element.className = 'size-full';
  const entry: Entry = {
    terminal,
    fit,
    element,
    opened: false,
    lastOutputSignal: 0,
    reading: { asking: false, error: '' },
    titleChanged: false,
    screenCheck: null,
  };
  entries.set(id, entry);

  terminal.onData((data) => {
    hooks?.write(id, data);
    // Clicking into or out of the window is not typing.
    if (!FOCUS_REPORTS.has(data)) {
      hooks?.signal(id, { type: 'input' });
    }
  });
  terminal.onResize(({ cols, rows }) => hooks?.resize(id, cols, rows));
  terminal.onTitleChange((title) => {
    entry.titleChanged = true;
    hooks?.signal(id, { type: 'title', title });
  });
  terminal.onBell(() => hooks?.signal(id, { type: 'notification', message: '' }));
  // OSC 9 is a notification, except "9;4", which reports progress and is not a question.
  terminal.parser.registerOscHandler(9, (payload) => {
    if (!payload.startsWith('4;')) {
      hooks?.signal(id, { type: 'notification', message: payload });
    }
    return true;
  });
  terminal.parser.registerOscHandler(777, (payload) => {
    hooks?.signal(id, { type: 'notification', message: notificationText(payload) });
    return true;
  });
  // Shift+Enter starts a new line in an agent's prompt instead of sending it.
  terminal.attachCustomKeyEventHandler((event) => {
    const plainShiftEnter =
      event.key === 'Enter' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
    if (!plainShiftEnter) {
      return true;
    }
    if (event.type === 'keydown') {
      hooks?.write(id, '\u001B\r');
    }
    return false;
  });

  return entry;
}

function entryFor(id: SessionId): Entry {
  return entries.get(id) ?? create(id);
}

/** A terminal's screen from top to bottom, one string per row. */
function screenRows(terminal: Terminal): Array<string> {
  const buffer = terminal.buffer.active;
  return Array.from(
    { length: terminal.rows },
    (_unused, row) => buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? '',
  );
}

/**
 * Reads the screen once output pauses, and reports what it shows if that has
 * changed. It is reported again after every title change, because the title
 * is how an agent says a turn has ended, and a turn can end the way the last did.
 */
function readScreenSoon(id: SessionId, entry: Entry): void {
  if (entry.screenCheck !== null) {
    clearTimeout(entry.screenCheck);
  }
  entry.screenCheck = setTimeout(() => {
    entry.screenCheck = null;
    const reading = readScreen(screenRows(entry.terminal));
    const changed =
      reading.asking !== entry.reading.asking || reading.error !== entry.reading.error;
    if (changed || entry.titleChanged) {
      entry.reading = reading;
      entry.titleChanged = false;
      hooks?.signal(id, { type: 'screen', ...reading });
    }
  }, SCREEN_CHECK_MS);
}

/** Feeds a session's output to its terminal, on screen or not. */
export function writeToTerminal(id: SessionId, data: string): void {
  const entry = entryFor(id);
  entry.terminal.write(data, () => readScreenSoon(id, entry));
  const now = Date.now();
  if (now - entry.lastOutputSignal >= OUTPUT_SIGNAL_MS) {
    entry.lastOutputSignal = now;
    hooks?.signal(id, { type: 'output' });
  }
}

/** Puts a session's terminal into the pane, sized to it and ready for typing. */
export function showTerminal(id: SessionId, host: HTMLElement): void {
  const entry = entryFor(id);
  host.replaceChildren(entry.element);
  if (!entry.opened) {
    entry.terminal.open(entry.element);
    entry.opened = true;
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      entry.terminal.loadAddon(webgl);
    } catch {
      // No WebGL here: xterm falls back to its slower renderer on its own.
    }
  }
  entry.fit.fit();
  paneSize = { cols: entry.terminal.cols, rows: entry.terminal.rows };
  entry.terminal.focus();
}

/** The pane's current size in columns and rows, or null before any terminal has been shown. */
export function currentPaneSize(): { cols: number; rows: number } | null {
  return paneSize;
}

export function fitTerminal(id: SessionId): void {
  const entry = entries.get(id);
  if (entry?.opened) {
    entry.fit.fit();
    paneSize = { cols: entry.terminal.cols, rows: entry.terminal.rows };
  }
}

export function focusTerminal(id: SessionId): void {
  entries.get(id)?.terminal.focus();
}

/** Throws away the terminals of sessions that have ended. */
export function keepOnlyTerminals(ids: ReadonlyArray<SessionId>): void {
  const alive = new Set(ids);
  for (const [id, entry] of entries) {
    if (alive.has(id)) {
      continue;
    }
    if (entry.screenCheck !== null) {
      clearTimeout(entry.screenCheck);
    }
    entry.terminal.dispose();
    entry.element.remove();
    entries.delete(id);
  }
}

export function setTerminalAppearance(next: Appearance): void {
  appearance = next;
  for (const entry of entries.values()) {
    entry.terminal.options.theme = terminalTheme(next);
  }
}

/** What a session's terminal shows right now, as plain text. For QA runs. */
export function readTerminalText(id: SessionId): string {
  const entry = entries.get(id);
  if (!entry) {
    return '';
  }
  const buffer = entry.terminal.buffer.active;
  const lines: Array<string> = [];
  for (let row = 0; row < buffer.length; row++) {
    lines.push(buffer.getLine(row)?.translateToString(true) ?? '');
  }
  return lines.join('\n').trimEnd();
}
