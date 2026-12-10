import './styles/app.css';
import '@xterm/xterm/css/xterm.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { App } from './App.tsx';
import { useAppStore } from './store/app-store.ts';
import {
  connectTerminals,
  keepOnlyTerminals,
  readTerminalText,
  setTerminalAppearance,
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

let announcedUpdate: string | null = null;

/** Says once that an update is waiting. Restarting ends every session, so it is offered, never done. */
function announceUpdate(version: string | null): void {
  if (version === null || version === announcedUpdate) {
    return;
  }
  announcedUpdate = version;
  toast(`Version ${version} is ready. Restarting ends your sessions.`, {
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
    resize: (id, cols, rows) => window.api.sessions.resize(id, { cols, rows }),
    signal: (id, signal) => store.getState().signal(id, signal),
  });
  window.api.sessions.onData(writeToTerminal);
  window.api.state.onChange((state) => {
    announceUpdate(state.updateReady);
    store.getState().applyState(state);
    keepOnlyTerminals(state.sessions.map((session) => session.id));
  });
  const initial = await window.api.state.get();
  store.getState().applyState(initial);
  announceUpdate(initial.updateReady);

  // The terminal measures its font once, so the font has to be there first.
  await document.fonts.load("13px 'JetBrains Mono Variable'").catch(() => undefined);

  if (window.api.qa) {
    // Lets an automated QA run put sessions into fixed states and read the terminal.
    window.qa = { store, readTerminalText };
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
