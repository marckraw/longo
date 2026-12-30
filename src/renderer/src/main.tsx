import './styles/app.css';
import '@xterm/xterm/css/xterm.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { finishedSessions, waitingSessions } from '@shared/attention.ts';
import { addressSide } from '@shared/links.ts';
import { touchedSince } from '@shared/untouched.ts';
import { App } from './App.tsx';
import { noteActivity, noteKey, refreshFocusLog } from './lib/focus-actions.ts';
import { useAppStore } from './store/app-store.ts';
import {
  connectTerminals,
  keepOnlyTerminals,
  pointOfTerminalText,
  prepareTerminals,
  readTerminalText,
  restoreScreens,
  setTerminalAppearance,
  setTerminalFontSize,
  saveChangedScreens,
  terminalLook,
  terminalSelection,
  terminalScreens,
  writeToTerminal,
} from './terminal/terminal-registry.ts';

/** The app follows the macOS appearance: dark when the system is dark. */
function followSystemAppearance(): void {
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = (): void => {
    document.documentElement.classList.toggle('dark', dark.matches);
    setTerminalAppearance(dark.matches ? 'dark' : 'light');
  };
  apply();
  dark.addEventListener('change', apply);
}

/** How often what the terminals show is saved, so that little is lost if the app dies. */
const SAVE_SCREENS_MS = 30_000;

/** How often the main process is told which sessions were touched, so it is kept through a restart. */
const REPORT_TOUCHES_MS = 30_000;
/** An agent coming back after a restart redraws for a moment. That is not counted as work. */
const SETTLE_MS = 20_000;

let announcedUpdate: string | null = null;

/** Says once that an update is waiting. Restarting stops what sessions are running, so it is offered, never done. */
function announceUpdate(version: string | null): void {
  if (version === null || version === announcedUpdate) {
    return;
  }
  announcedUpdate = version;
  toast(`Version ${version} is ready. Restarting stops what your sessions are running.`, {
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: 'Restart',
      onClick: () => {
        void window.api.updates.install();
      },
    },
  });
}

async function start(): Promise<void> {
  followSystemAppearance();
  const store = useAppStore;

  connectTerminals({
    write: (id, data) => window.api.sessions.write(id, data),
    wrote: (id, count) => window.api.sessions.wrote(id, count),
    resize: (id, cols, rows) => window.api.sessions.resize(id, { cols, rows }),
    signal: (id, signal) => store.getState().signal(id, signal),
    pointAt: (id, link) => {
      // Leaving a link in a terminal that is no longer the one pointed at changes nothing.
      const pointed = store.getState().pointedLink;
      if (link !== null) {
        // The address goes in a corner of the pane the link is in.
        const pane = document
          .querySelector(`[data-pane-session="${CSS.escape(id)}"] [data-terminal-pane]`)
          ?.getBoundingClientRect();
        const side = pane === undefined ? 'left' : addressSide(link, pane);
        store.getState().pointAtLink({ sessionId: id, address: link.address, side });
      } else if (pointed?.sessionId === id) {
        store.getState().pointAtLink(null);
      }
    },
    openLink: (address) => {
      void window.api.links.open(address);
    },
  });

  // What came back from before a restart has to be in hand before the sessions print anything.
  const restored = await window.api.sessions.restored();
  restoreScreens(restored.screens);
  if (restored.selectedId !== null) {
    store.getState().select(restored.selectedId);
  }
  store.subscribe((state, before) => {
    if (state.selectedId !== before.selectedId) {
      window.api.sessions.noteSelected(state.selectedId);
    }
    if (state.splits !== before.splits) {
      window.api.sessions.noteSplits(state.splits);
    }
  });
  window.api.sessions.onScreensWanted(() => terminalScreens());

  // The main process is told which sessions are waiting on you and which have
  // finished, each time that changes.
  let reported = '[[],[]]';
  store.subscribe((state) => {
    const waiting = waitingSessions(state.sessions, state.groups, state.statuses);
    const finished = finishedSessions(state.sessions, state.groups, state.statuses);
    const said = JSON.stringify([waiting, finished]);
    if (said !== reported) {
      reported = said;
      window.api.attention.report(waiting, finished);
    }
  });
  window.setInterval(() => {
    saveChangedScreens((screen) => void window.api.sessions.saveScreens([screen]));
  }, SAVE_SCREENS_MS);

  // The main process keeps when each session was last touched: typed in, or at work.
  const openedAt = Date.now();
  let touchesReportedAt = openedAt;
  window.setInterval(() => {
    const now = Date.now();
    const { sessions, statuses } = store.getState();
    const touched = touchedSince(sessions, statuses, touchesReportedAt, openedAt + SETTLE_MS, now);
    touchesReportedAt = now;
    if (touched.length > 0) {
      window.api.sessions.touch(touched);
    }
  }, REPORT_TOUCHES_MS);

  // The app never opens a dialog while you are typing, so it needs to know when you last did.
  window.addEventListener('keydown', noteKey, true);
  // Nor while you are away: it waits until you have moved the pointer or pressed a key here.
  for (const moved of ['mousemove', 'mousedown', 'wheel'] as const) {
    window.addEventListener(moved, noteActivity, { capture: true, passive: true });
  }
  // Every terminal follows the font size, those off screen and behind a dialog too.
  store.subscribe((state, before) => {
    if (state.settings.terminalFontSize !== before.settings.terminalFontSize) {
      setTerminalFontSize(state.settings.terminalFontSize);
    }
  });
  // The focus log is read again whenever the main process says it changed.
  store.subscribe((state, before) => {
    if (state.focus.version !== before.focus.version) {
      void refreshFocusLog();
    }
  });

  window.api.sessions.onData(writeToTerminal);
  window.api.state.onChange((state) => {
    announceUpdate(state.updateReady);
    store.getState().applyState(state);
    keepOnlyTerminals(state.sessions.map((session) => session.id));
  });
  const initial = await window.api.state.get();
  // The terminals that come back start at the size you chose.
  setTerminalFontSize(initial.settings.terminalFontSize);
  prepareTerminals(initial.sessions.map((session) => session.id));
  store.getState().applyState(initial);
  // The splits there were, now that the sessions they name are known.
  store.getState().restoreSplits(restored.splits);
  announceUpdate(initial.updateReady);

  // The terminal measures its font once, so the font has to be there first.
  await document.fonts.load("13px 'JetBrains Mono Variable'").catch(() => undefined);

  if (window.api.qa) {
    // Lets an automated QA run put sessions into fixed states and read the terminal.
    window.qa = {
      store,
      readTerminalText,
      pointOfTerminalText,
      terminalSelection,
      terminalLook,
    };
  }

  const root = document.querySelector('#root');
  if (!root) {
    throw new Error('The page has no #root element');
  }
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

await start();
