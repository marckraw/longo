// What the window does about toolkits.

import { toast } from 'sonner';
import { useAppStore } from '@/store/app-store.ts';
import { useToolkitStore } from '@/store/toolkit-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';
import { newSession } from './actions.ts';
import { putFocusOff } from './focus-actions.ts';

/** Typing goes on in the terminal once nothing is open over it. */
function backToTerminal(): void {
  const { selectedId } = useAppStore.getState();
  if (selectedId) {
    focusTerminal(selectedId);
  }
}

export function closeToolkit(): void {
  useToolkitStore.getState().setOpen(false);
  backToTerminal();
}

export function closeLandscape(): void {
  useAppStore.getState().showView('terminal');
  backToTerminal();
}

/**
 * Opens what every agent has in the folder of the session on screen, or closes
 * it. It takes the place of the focus log if that is open, and puts a question
 * about your focus off, as opening the log does.
 */
export function toggleLandscape(): void {
  const state = useAppStore.getState();
  if (state.view === 'landscape') {
    closeLandscape();
    return;
  }
  if (state.dialog?.kind === 'focus' || state.dialog?.kind === 'focus-over') {
    putFocusOff();
  }
  state.openDialog(null);
  const here = state.sessions.find((session) => session.id === state.selectedId);
  useToolkitStore.getState().lookAtFolder(here?.cwd ?? state.home);
  state.showView('landscape');
}

/**
 * Opens the toolkit of the session on screen, or closes it. A shell session has
 * none, so there it opens what an agent would have in that folder.
 */
export function toggleToolkit(): void {
  const { current, open, setOpen } = useToolkitStore.getState();
  const { view, showView } = useAppStore.getState();
  // Under the focus log or the landscape the toolkit cannot be seen, so there this shows it.
  if (open && view === 'terminal') {
    closeToolkit();
  } else if (!current) {
    toggleLandscape();
  } else {
    setOpen(true);
    showView('terminal');
  }
}

/** Starts a session beside this one, in its folder and its group. */
export async function newSessionHere(): Promise<void> {
  const { sessions, selectedId } = useAppStore.getState();
  const here = sessions.find((session) => session.id === selectedId);
  useToolkitStore.getState().setOpen(false);
  await newSession(here?.groupId ?? null);
}

export async function copyCommand(command: string): Promise<void> {
  await window.api.clipboard.write(command);
  toast('Copied. Run it in any session.');
}
