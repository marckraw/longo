// One xterm.js terminal per session, kept alive for as long as the session
// lives. Only the selected one is on screen; the others keep receiving output,
// so switching back shows exactly what happened meanwhile.

import { FitAddon } from '@xterm/addon-fit';
import { SerializeAddon } from '@xterm/addon-serialize';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import type { IMarker, ITheme } from '@xterm/xterm';
import { FONT_SIZE } from '@shared/font-size.ts';
import { STARTING_SIZE } from '@shared/ipc.ts';
import type { RestoredSessions, SessionScreen } from '@shared/ipc.ts';
import { isTerminalReply } from '@shared/terminal-replies.ts';
import { terminalText } from '@shared/terminal-text.ts';
import type { TerminalText } from '@shared/terminal-text.ts';
import { offeredNotice, restoredNotice } from '@shared/session-restore.ts';
import { readScreen } from '@shared/session-screen.ts';
import type { ScreenReading } from '@shared/session-screen.ts';
import type { SessionSignal } from '@shared/session-state.ts';
import type { CellSize } from '@shared/split.ts';
import type { Appearance, SessionId } from '@shared/types.ts';
import { terminalTheme } from './terminal-theme.ts';
import { goToText, terminalLines } from './terminal-lines.ts';
import { markTopLine, scrollToMark } from './top-line.ts';

interface Entry {
  terminal: Terminal;
  fit: FitAddon;
  serialize: SerializeAddon;
  /** The element xterm draws into; it is moved in and out of the pane */
  element: HTMLDivElement;
  opened: boolean;
  /** True once the shell has been told the terminal's size after its first fit */
  sized: boolean;
  /**
   * What the session has printed while its saved screen is still being put
   * back, or null once that is done. It is written after the saved screen.
   */
  held: Array<string> | null;
  /** True if the terminal has shown something new since its screen was last saved */
  changed: boolean;
  /**
   * True for a terminal that came back from before a restart and has not been
   * typed into since. Its saved screen is left as it is, so restarting twice
   * does not save a screen that is only the first one with a notice under it.
   */
  asRestored: boolean;
  lastOutputSignal: number;
  /** What the screen showed when it was last reported */
  reading: ScreenReading;
  /** True if the title has changed since the screen was last reported */
  titleChanged: boolean;
  /** The pending look at the screen, if output has arrived since the last one */
  screenCheck: ReturnType<typeof setTimeout> | null;
  /**
   * What draws it with WebGL, while it holds one of the window's few contexts.
   * Without one xterm draws it with its own renderer, which is several times slower.
   */
  webgl: WebglAddon | null;
  /** When it was last put on screen, counted in showings */
  shownAt: number;
  /** How much it has taken in since that was last said, in characters */
  takenIn: number;
  /** The line to keep at the top when it is next fitted, after a new font size, or null */
  topLine: IMarker | null;
}

/** A link the pointer is on: where it goes, and where in the window the pointer met it. */
export interface PointedLink {
  address: string;
  x: number;
  y: number;
}

export interface TerminalHooks {
  write: (id: SessionId, data: string) => void;
  /** The terminal has taken in this much more of what its session printed, in characters */
  wrote: (id: SessionId, count: number) => void;
  resize: (id: SessionId, cols: number, rows: number) => void;
  signal: (id: SessionId, signal: SessionSignal) => void;
  /** The pointer is on a link in this session's terminal, or has left it */
  pointAt: (id: SessionId, link: PointedLink | null) => void;
  /** A link was clicked */
  openLink: (address: string) => void;
}

const FONT = "'JetBrains Mono Variable', ui-monospace, monospace";
/** The line height the terminals are drawn with, as a multiple of the font size. */
const LINE_HEIGHT = 1.6;
/** How often, at most, output is reported as a sign of work. */
const OUTPUT_SIGNAL_MS = 250;
/** How long output has to pause before the screen is read. */
const SCREEN_CHECK_MS = 120;
/**
 * How much a terminal takes in before it says so. The shell is held back by
 * what it is ahead, so this has to be well under what it may be ahead.
 */
const TAKEN_IN_SAID = 50_000;
/** How many lines above the screen are saved for a restart. */
const SAVED_SCROLLBACK = 5000;
/** The longest the next terminal's screen waits for the window to have a moment. */
const SAVE_NEXT_MS = 1000;
/**
 * How many terminals are drawn with WebGL at once. Chromium gives a window 16
 * contexts, and when a 17th is asked for it takes the oldest away, whichever
 * terminal that belongs to and whether or not it is on screen. Staying under
 * 16, the terminals on screen and the ones you were last in keep theirs, and
 * one from further back gets a new one when it is shown again.
 */
const WEBGL_MOST = 14;
const RESET = '\u001B[0m';
const FAINT = '\u001B[2m';

const entries = new Map<SessionId, Entry>();
/** Screens saved before a restart, waiting for their sessions' terminals to be made */
const restoredScreens = new Map<SessionId, RestoredSessions['screens'][number]>();
/** The size of the terminal that was fitted to the pane last, for starting new sessions at it. */
let paneSize: { cols: number; rows: number } | null = null;
let appearance: Appearance = 'dark';
/** The font size every terminal has, in points. One made later starts at it. */
let fontSize: number = FONT_SIZE.usual;
/** The size of one character, as measured on screen at that font size, or null until it is. */
let measuredCell: CellSize | null = null;
let hooks: TerminalHooks | null = null;
/** How many times a terminal has been put on screen: the order they were last shown in. */
let showings = 0;

export function connectTerminals(connected: TerminalHooks): void {
  hooks = connected;
}

/** A click on a link opens it. The main button only: the other one opens the menu. */
function follow(event: MouseEvent, address: string): void {
  if (event.button === 0) {
    hooks?.openLink(address);
  }
}

/** "notify;title;body" is what OSC 777 carries; the body is the part worth showing. */
function notificationText(payload: string): string {
  const [kind, title = '', ...body] = payload.split(';');
  if (kind !== 'notify') {
    return '';
  }
  return body.length > 0 ? body.join(';') : title;
}

/** Hands over the screens saved before a restart. Each is shown when its session's terminal is made. */
export function restoreScreens(screens: RestoredSessions['screens']): void {
  for (const screen of screens) {
    restoredScreens.set(screen.id, screen);
  }
}

/** The row of the screen, counted from 1, that holds the last thing printed, or 0 on an empty screen. */
function lastPrintedRow(terminal: Terminal): number {
  const buffer = terminal.buffer.active;
  for (let row = terminal.rows - 1; row >= 0; row--) {
    if ((buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? '') !== '') {
      return row + 1;
    }
  }
  return 0;
}

function create(id: SessionId): Entry {
  const restored = restoredScreens.get(id);
  restoredScreens.delete(id);
  const terminal = new Terminal({
    // Starting at the pane's size means the shell is not resized the moment it is shown.
    // Before any pane has been measured, shells start at the starting size, and so does this.
    ...(paneSize ?? STARTING_SIZE),
    // A saved screen is put back at the size it was saved at, and fitted to the pane after.
    ...(restored && { cols: restored.cols, rows: restored.rows }),
    fontFamily: FONT,
    fontSize,
    lineHeight: LINE_HEIGHT,
    cursorBlink: true,
    scrollback: 10_000,
    theme: terminalTheme(appearance),
    // Text under a contrast of 4.5 on its own background, such as white a program puts
    // on red, is made lighter or darker until it reaches it. The theme's colours reach it already.
    minimumContrastRatio: 4.5,
    // Option keeps typing letters such as ą and ę; it is not turned into a Meta key.
    macOptionIsMeta: false,
    // A right-click opens the menu and leaves the selection alone. Left to itself
    // xterm selects the word under the pointer, which on a link is a piece of its address.
    rightClickSelectsWord: false,
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  const serialize = new SerializeAddon();
  terminal.loadAddon(serialize);
  const element = document.createElement('div');
  element.className = 'size-full';
  const entry: Entry = {
    terminal,
    fit,
    serialize,
    element,
    opened: false,
    sized: false,
    held: restored ? [] : null,
    changed: false,
    asRestored: restored !== undefined,
    lastOutputSignal: 0,
    reading: { asking: false, error: '', busy: false },
    titleChanged: false,
    screenCheck: null,
    webgl: null,
    shownAt: 0,
    takenIn: 0,
    topLine: null,
  };
  entries.set(id, entry);

  terminal.onData((data) => {
    hooks?.write(id, data);
    // What the terminal answers a program by itself is not typing, and nor is
    // clicking into or out of the window.
    if (!isTerminalReply(data)) {
      entry.asRestored = false;
      hooks?.signal(id, { type: 'input' });
    }
  });
  terminal.onResize(({ cols, rows }) => hooks?.resize(id, cols, rows));
  terminal.onTitleChange((title) => {
    entry.titleChanged = true;
    hooks?.signal(id, { type: 'title', title });
  });
  terminal.onBell(() => hooks?.signal(id, { type: 'notification', message: '' }));
  // Links. A web address in what is printed is one, and so are words a program
  // has linked to an address (OSC 8), which can be any address at all: what a
  // click may open is decided where it is opened, not here. Left to itself
  // xterm asks "do you want to navigate?" and then opens a window of its own.
  const pointAt = (event: MouseEvent, address: string): void => {
    hooks?.pointAt(id, { address, x: event.clientX, y: event.clientY });
  };
  const pointAway = (): void => hooks?.pointAt(id, null);
  terminal.options.linkHandler = {
    activate: follow,
    hover: pointAt,
    leave: pointAway,
    allowNonHttpProtocols: true,
  };
  terminal.loadAddon(new WebLinksAddon(follow, { hover: pointAt, leave: pointAway }));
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

  if (restored) {
    // The saved screen first, then a line saying so, then whatever the new shell prints.
    terminal.write(restored.screen, () => {
      // And, if what it was running is waiting at the new prompt, a line that says so.
      const lines = [
        restoredNotice(restored.savedAt),
        ...(restored.offered === null ? [] : [offeredNotice(restored.offered)]),
      ];
      const notice = `${RESET}${FAINT}${lines.join('\r\n')}${RESET}`;
      // The cursor was saved where it stood, which can be above the last line.
      const below = `\u001B[${Math.max(lastPrintedRow(terminal), 1)};1H\r\n\r\n`;
      terminal.write(`${below}${notice}\r\n\r\n`, () => {
        const held = entry.held ?? [];
        entry.held = null;
        if (entry.opened) {
          fitToPane(id, entry);
        }
        for (const data of held) {
          writeToTerminal(id, data);
        }
        // Only what the new shell printed counts as new.
        entry.changed = false;
      });
    });
  }

  return entry;
}

/** Sizes a terminal to the pane it is in. The shell is told the first time, whether or not it changed. */
function fitToPane(id: SessionId, entry: Entry): void {
  // A saved screen is put back at its own size first.
  if (entry.held !== null) {
    return;
  }
  entry.fit.fit();
  if (entry.topLine !== null) {
    // xterm takes in the new height of a line with the next frame. Scrolled before
    // that, it would land somewhere else.
    requestAnimationFrame(() => {
      // The session may have been closed in between.
      if (entry.topLine !== null && entries.get(id) === entry) {
        scrollToMark(entry.terminal, entry.topLine);
        entry.topLine = null;
      }
    });
  }
  paneSize = { cols: entry.terminal.cols, rows: entry.terminal.rows };
  if (!entry.sized) {
    entry.sized = true;
    hooks?.resize(id, entry.terminal.cols, entry.terminal.rows);
  }
}

function entryFor(id: SessionId): Entry {
  return entries.get(id) ?? create(id);
}

/**
 * Makes the terminals of the sessions that are there when the window opens,
 * before any pane has been measured: their shells started without knowing its size.
 */
export function prepareTerminals(ids: ReadonlyArray<SessionId>): void {
  for (const id of ids) {
    entryFor(id);
  }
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
      reading.asking !== entry.reading.asking ||
      reading.error !== entry.reading.error ||
      reading.busy !== entry.reading.busy;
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
  if (entry.held !== null) {
    entry.held.push(data);
    return;
  }
  entry.changed = true;
  entry.terminal.write(data, () => {
    readScreenSoon(id, entry);
    entry.takenIn += data.length;
    if (entry.takenIn >= TAKEN_IN_SAID) {
      hooks?.wrote(id, entry.takenIn);
      entry.takenIn = 0;
    }
  });
  const now = Date.now();
  if (now - entry.lastOutputSignal >= OUTPUT_SIGNAL_MS) {
    entry.lastOutputSignal = now;
    hooks?.signal(id, { type: 'output' });
  }
}

/**
 * Gives a terminal that is on screen a WebGL context if it has none, then takes
 * the contexts of the terminals that have been off screen longest, until no
 * more than WEBGL_MOST are held.
 */
function drawWithWebgl(entry: Entry): void {
  if (entry.webgl === null) {
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        // xterm goes on with its slower renderer, until the terminal is shown again.
        webgl.dispose();
        if (entry.webgl === webgl) {
          entry.webgl = null;
        }
      });
      entry.terminal.loadAddon(webgl);
      entry.webgl = webgl;
    } catch {
      // No WebGL here: xterm falls back to its slower renderer on its own.
    }
  }
  const drawn = [...entries.values()].filter((each) => each.webgl !== null);
  const offScreen = drawn
    .filter((each) => !each.element.isConnected)
    .toSorted((a, b) => a.shownAt - b.shownAt);
  for (const each of offScreen.slice(0, Math.max(0, drawn.length - WEBGL_MOST))) {
    releaseWebgl(each);
  }
}

/**
 * Gives a terminal's WebGL context back to the window, now. Disposing of what
 * draws with it is not enough: the context then waits for the garbage
 * collector, and until that comes it still counts as one of the window's 16.
 */
function releaseWebgl(entry: Entry): void {
  const { webgl } = entry;
  if (webgl === null) {
    return;
  }
  // Asking a canvas for the kind of context it already has gives that context.
  const contexts = [...entry.element.querySelectorAll('canvas')].map((canvas) =>
    canvas.getContext('webgl2'),
  );
  entry.webgl = null;
  webgl.dispose();
  for (const context of contexts) {
    context?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/**
 * Puts a session's terminal into a pane, sized to it. With `takeKeys` it is
 * ready for typing; the pane you are not in is shown without taking the keys.
 */
export function showTerminal(id: SessionId, host: HTMLElement, takeKeys: boolean): void {
  const entry = entryFor(id);
  host.replaceChildren(entry.element);
  if (!entry.opened) {
    entry.terminal.open(entry.element);
    entry.opened = true;
  }
  showings += 1;
  entry.shownAt = showings;
  drawWithWebgl(entry);
  fitToPane(id, entry);
  if (takeKeys) {
    entry.terminal.focus();
  }
}

/**
 * The size of one character in a terminal, in points. It is read from a
 * terminal that is on screen. Before there is one it is worked out from the
 * font, which is close enough to say whether the panes of a split fit.
 */
export function cellSize(): CellSize {
  if (measuredCell !== null) {
    return measuredCell;
  }
  for (const entry of entries.values()) {
    const box = entry.element.querySelector('.xterm-screen')?.getBoundingClientRect();
    if (entry.opened && box && box.width > 0 && box.height > 0) {
      measuredCell = {
        width: box.width / entry.terminal.cols,
        height: box.height / entry.terminal.rows,
      };
      return measuredCell;
    }
  }
  const context = document.createElement('canvas').getContext('2d');
  let width = fontSize * 0.6;
  if (context) {
    context.font = `${fontSize}px ${FONT}`;
    width = context.measureText('m').width || width;
  }
  return { width, height: Math.ceil(fontSize * LINE_HEIGHT) };
}

/** The pane's current size in columns and rows, or null before any terminal has been shown. */
export function currentPaneSize(): { cols: number; rows: number } | null {
  return paneSize;
}

export function fitTerminal(id: SessionId): void {
  const entry = entries.get(id);
  if (entry?.opened) {
    fitToPane(id, entry);
  }
}

export function focusTerminal(id: SessionId): void {
  entries.get(id)?.terminal.focus();
}

/**
 * Has a session's terminal look again for a link at a place in the window. A
 * link is only noticed when the pointer moves to another character, and a
 * right-click can come without that: straight after a menu has closed, the
 * pointer is where it was. So the terminal is shown the pointer one row away,
 * and then back where it is.
 */
export function lookForLinkAt(id: SessionId, x: number, y: number): void {
  const entry = entries.get(id);
  const screen = entry?.element.querySelector('.xterm-screen');
  if (!entry || !screen) {
    return;
  }
  const box = screen.getBoundingClientRect();
  const row = box.height / entry.terminal.rows;
  const elsewhere = y - row > box.top ? y - row : y + row;
  for (const clientY of [elsewhere, y]) {
    screen.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY, bubbles: true }));
  }
}

/** What is selected in a session's terminal, or '' if nothing is. */
export function terminalSelection(id: SessionId): string {
  return entries.get(id)?.terminal.getSelection() ?? '';
}

/** Pastes text into a session's terminal, the way Command V does. */
export function pasteIntoTerminal(id: SessionId, text: string): void {
  entries.get(id)?.terminal.paste(text);
}

/**
 * Where in the window some text on a session's screen is: the middle of its
 * last appearance, or null if it is not on screen. For QA runs, which have to
 * point at a link and can only be told what it says.
 */
export function pointOfTerminalText(id: SessionId, text: string): { x: number; y: number } | null {
  const entry = entries.get(id);
  const screen = entry?.element.querySelector('.xterm-screen');
  if (!entry || !screen) {
    return null;
  }
  const { terminal } = entry;
  const buffer = terminal.buffer.active;
  const box = screen.getBoundingClientRect();
  for (let row = terminal.rows - 1; row >= 0; row--) {
    const line = buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? '';
    const column = line.lastIndexOf(text);
    if (column !== -1) {
      return {
        x: box.left + (column + text.length / 2) * (box.width / terminal.cols),
        y: box.top + (row + 0.5) * (box.height / terminal.rows),
      };
    }
  }
  return null;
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
    releaseWebgl(entry);
    entry.terminal.dispose();
    entry.element.remove();
    entries.delete(id);
  }
}

/**
 * True if what a terminal shows is to be saved: not while its saved screen is
 * still being put back, and not while it is left as it came back.
 */
function isSaved(entry: Entry): boolean {
  return entry.held === null && !entry.asRestored;
}

/** What one terminal shows, to be saved for the next restart. */
function screenOf(id: SessionId, entry: Entry): SessionScreen {
  entry.changed = false;
  return {
    id,
    // A full-screen program's screen is its own to redraw, and so are the
    // modes a program switched on: neither belongs to the shell that comes back.
    screen: entry.serialize.serialize({
      scrollback: SAVED_SCROLLBACK,
      excludeAltBuffer: true,
      excludeModes: true,
    }),
    cols: entry.terminal.cols,
    rows: entry.terminal.rows,
  };
}

/** What every terminal shows, all at once: the app is about to quit and waits for it. */
export function terminalScreens(): Array<SessionScreen> {
  return [...entries].flatMap(([id, entry]) => (isSaved(entry) ? [screenOf(id, entry)] : []));
}

/**
 * Saves what the terminals show that is new since it was last saved: one
 * terminal at a time, each when the window has a moment. Writing down a
 * terminal with all its lines above the screen takes about 35 ms, and the
 * window does nothing else meanwhile. Five in one go held it up for 175 ms.
 */
export function saveChangedScreens(save: (screen: SessionScreen) => void): void {
  const ids = [...entries].flatMap(([id, entry]) => (entry.changed ? [id] : []));
  const next = (): void => {
    const id = ids.shift();
    const entry = id === undefined ? undefined : entries.get(id);
    if (id !== undefined && entry?.changed === true && isSaved(entry)) {
      save(screenOf(id, entry));
    }
    if (ids.length > 0) {
      requestIdleCallback(next, { timeout: SAVE_NEXT_MS });
    }
  };
  if (ids.length > 0) {
    requestIdleCallback(next, { timeout: SAVE_NEXT_MS });
  }
}

/**
 * Gives every terminal a font size, whether it is on screen or not; WebGL
 * draws its characters again by itself. Those on screen are fitted to their
 * panes at once, so their programs are told the new columns and rows, and the
 * others when they are next shown. One scrolled back keeps the line at its top
 * there through the fit. The size of a character is measured again, since how
 * small a pane of a split may be is worked out from it.
 */
export function setTerminalFontSize(size: number): void {
  if (size === fontSize) {
    return;
  }
  fontSize = size;
  measuredCell = null;
  for (const [id, entry] of entries) {
    // Scrolled back, you stay at the line you were reading. One still marked has not
    // been scrolled back to since the last change, so its mark is the one to keep.
    entry.topLine ??= markTopLine(entry.terminal);
    entry.terminal.options.fontSize = size;
    if (entry.opened && entry.element.isConnected) {
      fitToPane(id, entry);
    }
  }
}

export function setTerminalAppearance(next: Appearance): void {
  appearance = next;
  for (const entry of entries.values()) {
    entry.terminal.options.theme = terminalTheme(next);
  }
}

/**
 * What a session's terminal shows right now, as plain text. For QA runs. A line
 * too long for the terminal is read as the one line it is, however many rows it
 * takes: where it wraps depends on the width of the window and the length of
 * the prompt, and neither is the same on every Mac.
 */
export function readTerminalText(id: SessionId): string {
  const entry = entries.get(id);
  if (!entry) {
    return '';
  }
  return terminalLines(entry.terminal).lines.join('\n').trimEnd();
}

/**
 * What every terminal says, for looking through. It takes about 10 ms for one
 * with all its 10,000 lines, so it is read once for a search and not at every letter.
 */
export function terminalTexts(): Map<SessionId, TerminalText> {
  return new Map(
    [...entries].map(([id, { terminal }]) => [id, terminalText(terminalLines(terminal).lines)]),
  );
}

/**
 * Goes to the newest place where a session's terminal says what was typed, and
 * selects it. Two frames on: by then it is in its pane and fitted to it, which
 * lays its lines out again and would undo both.
 */
export function showTextInTerminal(id: SessionId, typed: string): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const entry = entries.get(id);
      if (entry?.opened) {
        goToText(entry.terminal, typed);
      }
    });
  });
}

/** The colours and the contrast a session's terminal was given. For QA runs. */
export function terminalLook(
  id: SessionId,
): { theme: ITheme | undefined; minimumContrastRatio: number | undefined } | null {
  const entry = entries.get(id);
  if (!entry) {
    return null;
  }
  const { theme, minimumContrastRatio } = entry.terminal.options;
  return { theme, minimumContrastRatio };
}
