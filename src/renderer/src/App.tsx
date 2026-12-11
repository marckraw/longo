import { useEffect } from 'react';
import type { AppCommand } from '@shared/ipc.ts';
import { CloseAllDialog } from '@/components/CloseAllDialog.tsx';
import { CloseSessionDialog } from '@/components/CloseSessionDialog.tsx';
import { GroupDialog } from '@/components/GroupDialog.tsx';
import { JumpDialog } from '@/components/JumpDialog.tsx';
import { SettingsDialog } from '@/components/SettingsDialog.tsx';
import { SidebarEdge } from '@/components/SidebarEdge.tsx';
import { Sidebar } from '@/components/Sidebar.tsx';
import { TerminalPane } from '@/components/TerminalPane.tsx';
import { Toaster } from '@/components/ui/sonner';
import { askToCloseSession, jumpTo, newSession } from '@/lib/actions.ts';
import { orderedSessions, useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';

function runCommand(command: AppCommand): void {
  const state = useAppStore.getState();
  switch (command.type) {
    case 'new-session':
      void newSession(null);
      return;
    case 'new-group':
      state.openDialog({ kind: 'new-group', sessionIds: [] });
      return;
    case 'open-settings':
      state.openDialog({ kind: 'settings' });
      return;
    case 'jump':
      // Command K opens Jump, and closes it again.
      if (state.dialog?.kind === 'jump') {
        state.openDialog(null);
        if (state.selectedId) {
          focusTerminal(state.selectedId);
        }
      } else {
        state.openDialog({ kind: 'jump' });
      }
      return;
    case 'close-session':
      if (state.selectedId) {
        void askToCloseSession(state.selectedId);
      }
      return;
    case 'show-session':
      // A notification was clicked: go to its session, whatever was open.
      state.openDialog(null);
      void jumpTo(command.id);
      focusTerminal(command.id);
      return;
    case 'select-session': {
      const session = orderedSessions(state.sessions, state.groups)[command.index];
      if (!session) {
        return;
      }
      state.select(session.id);
      focusTerminal(session.id);
    }
  }
}

function Dialogs() {
  const dialog = useAppStore((state) => state.dialog);
  const groups = useAppStore((state) => state.groups);
  const sessions = useAppStore((state) => state.sessions);
  const openDialog = useAppStore((state) => state.openDialog);
  const close = (): void => {
    openDialog(null);
    const { selectedId } = useAppStore.getState();
    if (selectedId) {
      focusTerminal(selectedId);
    }
  };

  if (!dialog) {
    return null;
  }
  if (dialog.kind === 'new-group') {
    return <GroupDialog group={null} initialSessionIds={dialog.sessionIds} onClose={close} />;
  }
  if (dialog.kind === 'settings') {
    return <SettingsDialog onClose={close} />;
  }
  if (dialog.kind === 'jump') {
    return <JumpDialog onClose={close} />;
  }
  if (dialog.kind === 'close-session') {
    const session = sessions.find((candidate) => candidate.id === dialog.sessionId);
    return session ? <CloseSessionDialog session={session} onClose={close} /> : null;
  }
  const group = groups.find((candidate) => candidate.id === dialog.groupId);
  if (!group) {
    return null;
  }
  if (dialog.kind === 'close-all') {
    return <CloseAllDialog group={group} onClose={close} />;
  }
  const members = sessions
    .filter((session) => session.groupId === group.id)
    .map((session) => session.id);
  return <GroupDialog key={group.id} group={group} initialSessionIds={members} onClose={close} />;
}

export function App() {
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);

  useEffect(() => window.api.commands.onCommand(runCommand), []);

  // One clock for every row, so "Working, 2 min" keeps counting.
  useEffect(() => {
    const timer = window.setInterval(() => useAppStore.getState().tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="relative flex h-full">
      {sidebarOpen && <Sidebar />}
      <TerminalPane />
      {sidebarOpen && <SidebarEdge />}
      <Dialogs />
      <Toaster />
    </div>
  );
}
