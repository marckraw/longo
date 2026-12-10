import { Folder, PanelLeft } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { sessionName, shortFolder } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import { newSession } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { fitTerminal, showTerminal } from '@/terminal/terminal-registry.ts';

/** The strip above the terminal: which session this is, and its current folder. */
function PaneBar() {
  const session = useAppStore((state) =>
    state.sessions.find((candidate) => candidate.id === state.selectedId),
  );
  const status = useAppStore((state) =>
    state.selectedId ? state.statuses[state.selectedId] : undefined,
  );
  const home = useAppStore((state) => state.home);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);

  return (
    <div
      className={cn(
        'flex h-13 shrink-0 items-center gap-2.5 border-b border-line pr-6 drag-region',
        // With the sidebar hidden, the traffic lights sit over this bar and need room.
        sidebarOpen ? 'pl-6' : 'pl-22',
      )}
    >
      {!sidebarOpen && (
        <button
          type="button"
          aria-label="Show the sidebar"
          onClick={toggleSidebar}
          className="rounded-sm p-0.5 text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
        >
          <PanelLeft className="size-4" />
        </button>
      )}
      {session && (
        <>
          <span className="truncate text-sm font-medium" data-pane-title>
            {sessionName(session, status ?? initialStatus(0))}
          </span>
          <Folder className="size-3.5 shrink-0 text-ink-faint" />
          <span className="truncate text-sm text-ink-faint">{shortFolder(session.cwd, home)}</span>
        </>
      )}
    </div>
  );
}

export function TerminalPane() {
  const selectedId = useAppStore((state) => state.selectedId);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const draggingSidebar = useAppStore((state) => state.sidebarDrag !== null);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedId && host.current) {
      showTerminal(selectedId, host.current);
    }
  }, [selectedId]);

  // Keep the terminal's rows and columns matched to the space it has. Not while
  // the sidebar's edge is being dragged: the programs in the terminal are told
  // their new size once, when the edge is let go, not at every step.
  useEffect(() => {
    const element = host.current;
    if (!element || !selectedId || draggingSidebar) {
      return undefined;
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitTerminal(selectedId));
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [selectedId, sidebarOpen, draggingSidebar]);

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-surface-terminal">
      <PaneBar />
      {selectedId ? (
        <div className="min-h-0 flex-1 px-6 pt-5 pb-4">
          <div ref={host} className="size-full" data-terminal-host />
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-start justify-center gap-3 px-16">
          <p className="text-lg font-semibold">No sessions are open.</p>
          <p className="text-sm text-ink-muted">Start one to get a terminal.</p>
          <button
            type="button"
            onClick={() => void newSession(null)}
            className="h-9 rounded-md bg-ink px-4 text-sm font-medium text-surface-terminal outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            New session
          </button>
        </div>
      )}
    </main>
  );
}
