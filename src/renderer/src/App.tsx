import { useEffect } from 'react';
import type { AppCommand } from '@shared/ipc.ts';
import { shownSplit } from '@shared/split.ts';
import { CategoriesDialog } from '@/components/CategoriesDialog.tsx';
import { CloseAllDialog } from '@/components/CloseAllDialog.tsx';
import { CloseSessionDialog } from '@/components/CloseSessionDialog.tsx';
import { FocusDialog } from '@/components/FocusDialog.tsx';
import { FocusLog } from '@/components/FocusLog.tsx';
import { FocusOverDialog } from '@/components/FocusOverDialog.tsx';
import { GroupDialog } from '@/components/GroupDialog.tsx';
import { JumpDialog } from '@/components/JumpDialog.tsx';
import { LandscapeView } from '@/components/LandscapeView.tsx';
import { SettingsDialog } from '@/components/SettingsDialog.tsx';
import { SidebarEdge } from '@/components/SidebarEdge.tsx';
import { TidyDialog } from '@/components/TidyDialog.tsx';
import { Sidebar } from '@/components/Sidebar.tsx';
import { TerminalPane } from '@/components/TerminalPane.tsx';
import { Toaster } from '@/components/ui/sonner';
import { askToCloseSession, jumpTo, newSession, setFontSize, splitNew } from '@/lib/actions.ts';
import { askIfDue, closeFocusLog, openFocus, toggleFocusLog } from '@/lib/focus-actions.ts';
import { closeLandscape, toggleLandscape, toggleToolkit } from '@/lib/toolkit-actions.ts';
import { useToolkits } from '@/lib/use-toolkits.ts';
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
        state.openDialog({ kind: 'jump', here: false });
      }
      return;
    case 'focus':
      // With one of its dialogs already open, there is nothing more to open.
      if (state.dialog?.kind === 'focus' || state.dialog?.kind === 'focus-over') {
        return;
      }
      void openFocus();
      return;
    case 'focus-log':
      toggleFocusLog();
      return;
    case 'toolkit':
      toggleToolkit();
      return;
    case 'landscape':
      toggleLandscape();
      return;
    case 'close-session':
      // With something over the terminal, Command W closes what you are looking at.
      if (state.view === 'focus-log') {
        closeFocusLog();
        return;
      }
      if (state.view === 'landscape') {
        closeLandscape();
        return;
      }
      if (state.selectedId) {
        void askToCloseSession(state.selectedId);
      }
      return;
    case 'split':
      void splitNew(command.way);
      return;
    case 'show-alone':
      // Only the pane you are in, or all of them again. The split is kept.
      if (shownSplit(state) !== null) {
        state.toggleAlone();
        if (state.selectedId) {
          focusTerminal(state.selectedId);
        }
      }
      return;
    case 'go-to-pane': {
      // With one pane there is nowhere to go, and nothing over the terminal is closed for it.
      if (shownSplit(state) !== null) {
        state.goToward(command.to);
        const { selectedId } = useAppStore.getState();
        if (selectedId) {
          focusTerminal(selectedId);
        }
      }
      return;
    }
    case 'font-size':
      // From anywhere, a dialog open or not: what is behind it follows.
      void setFontSize(command.change);
      return;
    case 'show-session':
      // A notification was clicked: go to its session, whatever was open.
      state.openDialog(null);
      void jumpTo(command.id);
      focusTerminal(command.id);
      return;
    case 'select-session': {
      const session = orderedSessions(state.sessions, state.groups, state.splits)[command.index];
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
  const focus = useAppStore((state) => state.focus);
  const focusLog = useAppStore((state) => state.focusLog);
  const openDialog = useAppStore((state) => state.openDialog);
  const close = (): void => {
    openDialog(null);
    const { selectedId, view } = useAppStore.getState();
    // With the focus log over the terminal, the keys stay with the log.
    if (selectedId && view === 'terminal') {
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
    return <JumpDialog here={dialog.here} onClose={close} />;
  }
  if (dialog.kind === 'focus') {
    return (
      <FocusDialog
        // A focus that has just ended fills the dialog in afresh.
        key={dialog.ended ? `after ${dialog.ended.name}` : 'new'}
        asked={dialog.asked}
        ended={dialog.ended}
        editing={null}
        onClose={close}
      />
    );
  }
  if (dialog.kind === 'edit-focus') {
    const editing =
      focus.current?.id === dialog.focusId
        ? focus.current
        : focusLog.find((candidate) => candidate.id === dialog.focusId);
    return editing ? (
      <FocusDialog key={editing.id} asked={false} ended={null} editing={editing} onClose={close} />
    ) : null;
  }
  if (dialog.kind === 'focus-over') {
    return focus.current ? <FocusOverDialog focus={focus.current} onClose={close} /> : null;
  }
  if (dialog.kind === 'tidy') {
    return <TidyDialog onClose={close} />;
  }
  if (dialog.kind === 'categories') {
    return <CategoriesDialog onClose={close} />;
  }
  if (dialog.kind === 'close-session') {
    const session = sessions.find((candidate) => candidate.id === dialog.sessionId);
    return session ? (
      <CloseSessionDialog session={session} warning={dialog.warning} onClose={close} />
    ) : null;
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
  const view = useAppStore((state) => state.view);

  useToolkits();
  useEffect(() => window.api.commands.onCommand(runCommand), []);

  // One clock for every row, so "Working, 2 min" keeps counting. The same
  // clock decides when to ask what you are focusing on.
  useEffect(() => {
    const timer = window.setInterval(() => {
      useAppStore.getState().tick(Date.now());
      askIfDue();
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="relative flex h-full">
      {sidebarOpen && <Sidebar />}
      {/* The focus log and the landscape lie over the panes, which keep their size and keep running. */}
      <div className="relative flex min-w-0 flex-1">
        <TerminalPane />
        {view === 'focus-log' && <FocusLog />}
        {view === 'landscape' && <LandscapeView />}
      </div>
      {sidebarOpen && <SidebarEdge />}
      <Dialogs />
      <Toaster />
    </div>
  );
}
