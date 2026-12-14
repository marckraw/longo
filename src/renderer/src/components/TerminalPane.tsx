import { ArrowUpRight, Folder, PanelLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { canOpenLink, shortAddress } from '@shared/links.ts';
import type { Browser } from '@shared/links.ts';
import { sessionName, shortFolder } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import type { SessionId } from '@shared/types.ts';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { newSession } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { useToolkitStore } from '@/store/toolkit-store.ts';
import {
  fitTerminal,
  focusTerminal,
  lookForLinkAt,
  pasteIntoTerminal,
  showTerminal,
  terminalSelection,
} from '@/terminal/terminal-registry.ts';
import { ToolkitButton } from './ToolkitButton.tsx';
import { ToolkitPanel } from './ToolkitPanel.tsx';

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
      <ToolkitButton />
    </div>
  );
}

/**
 * Where the link under the pointer goes, at the foot of the pane. A program
 * can link any words to any address, so the address itself is always shown.
 */
function LinkAddress({ sessionId }: { sessionId: SessionId }) {
  const pointed = useAppStore((state) => state.pointedLink);
  if (pointed === null || pointed.sessionId !== sessionId) {
    return null;
  }
  return (
    <div
      data-link-address
      className={cn(
        'pointer-events-none absolute bottom-3 flex max-w-[70%] items-center gap-2 rounded-md border border-line bg-surface-raised px-2.5 py-1 text-xs text-ink-muted shadow-sm',
        pointed.side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      <ArrowUpRight className="size-3.5 shrink-0 text-ink-faint" />
      <span className="truncate">{pointed.address}</span>
    </div>
  );
}

/** What the terminal's menu is about: the link that was right-clicked, or the text selected. */
interface MenuSubject {
  link: string | null;
  selection: string;
}

/** The terminal's right-click menu: a link's own, or Copy and Paste anywhere else. */
function TerminalMenu({ sessionId, subject }: { sessionId: SessionId; subject: MenuSubject }) {
  const [browsers, setBrowsers] = useState<Array<Browser>>([]);
  const { link, selection } = subject;
  const opens = link !== null && canOpenLink(link);

  // Which browsers this Mac has is asked when a link's menu opens, not before.
  useEffect(() => {
    if (!opens) {
      return undefined;
    }
    let wanted = true;
    void window.api.links.browsers().then((found) => {
      if (wanted) {
        setBrowsers(found);
      }
    });
    return () => {
      wanted = false;
    };
  }, [opens, link]);

  if (link === null) {
    return (
      <ContextMenuContent className="w-52" data-terminal-menu>
        <ContextMenuItem
          disabled={selection === ''}
          onClick={() => void window.api.clipboard.write(selection)}
        >
          Copy
          <ContextMenuShortcut className="font-keys">⌘C</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onClick={() => {
            void window.api.clipboard.read().then((text) => pasteIntoTerminal(sessionId, text));
          }}
        >
          Paste
          <ContextMenuShortcut className="font-keys">⌘V</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    );
  }
  return (
    <ContextMenuContent className="w-62" data-terminal-menu>
      <div className="truncate px-2 py-1.5 text-xs text-ink-faint" data-menu-address>
        {shortAddress(link)}
      </div>
      <ContextMenuSeparator />
      {opens && (
        <>
          <ContextMenuItem onClick={() => void window.api.links.open(link)}>
            Open link
          </ContextMenuItem>
          {browsers.length > 0 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>Open with</ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-52">
                {browsers.map((browser) => (
                  <ContextMenuItem
                    key={browser.path}
                    onClick={() => void window.api.links.openWith(link, browser.path)}
                  >
                    {browser.name}
                    {browser.isDefault && (
                      <span className="ml-auto text-xs text-ink-faint">default</span>
                    )}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem onClick={() => void window.api.clipboard.write(link)}>
        Copy link
      </ContextMenuItem>
    </ContextMenuContent>
  );
}

export function TerminalPane() {
  const selectedId = useAppStore((state) => state.selectedId);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const draggingSidebar = useAppStore((state) => state.sidebarDrag !== null);
  // The focus log or the landscape lies over the pane. While one does, nothing here takes a key or a click.
  const covered = useAppStore((state) => state.view !== 'terminal');
  const host = useRef<HTMLDivElement>(null);
  const [menuSubject, setMenuSubject] = useState<MenuSubject>({ link: null, selection: '' });

  useEffect(() => {
    if (selectedId && host.current) {
      showTerminal(selectedId, host.current);
    }
  }, [selectedId]);

  // When it goes away the keys go back to the terminal, however it went:
  // Esc, a click on a session, a shortcut. Not while a dialog
  // or the toolkit has them.
  useEffect(() => {
    const { dialog } = useAppStore.getState();
    if (!covered && selectedId && dialog === null && !useToolkitStore.getState().open) {
      focusTerminal(selectedId);
    }
    // Only the pane being uncovered is the occasion; choosing a session has its own.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [covered]);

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
    <main className="relative flex min-w-0 flex-1 flex-col bg-surface-terminal" inert={covered}>
      <PaneBar />
      <ToolkitPanel />
      {selectedId ? (
        <ContextMenu
          onOpenChange={(open) => {
            if (!open) {
              // Typing goes on where it was, whatever the menu did: at once, so
              // nothing typed lands in a menu that is still fading out, and again
              // after the menu has put the focus back where it thinks it belongs.
              focusTerminal(selectedId);
              requestAnimationFrame(() => focusTerminal(selectedId));
              return;
            }
            // The link is noted as the menu opens: the pointer leaves it for the menu.
            const pointed = useAppStore.getState().pointedLink;
            setMenuSubject({
              link: pointed?.sessionId === selectedId ? pointed.address : null,
              selection: terminalSelection(selectedId),
            });
          }}
        >
          <ContextMenuTrigger
            className="relative min-h-0 flex-1 px-6 pt-5 pb-4"
            data-terminal-pane
            // Before the menu opens, so it opens knowing what is under the pointer.
            onContextMenuCapture={(event) =>
              lookForLinkAt(selectedId, event.clientX, event.clientY)
            }
          >
            <div ref={host} className="size-full" data-terminal-host />
            <LinkAddress sessionId={selectedId} />
          </ContextMenuTrigger>
          <TerminalMenu sessionId={selectedId} subject={menuSubject} />
        </ContextMenu>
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
