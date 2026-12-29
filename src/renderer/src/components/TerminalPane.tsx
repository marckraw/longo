import {
  ArrowUpRight,
  Columns2,
  Folder,
  Maximize2,
  Minimize2,
  PanelLeft,
  Rows2,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { rowMark } from '@shared/agents.ts';
import { canOpenLink, shortAddress } from '@shared/links.ts';
import type { Browser } from '@shared/links.ts';
import { sessionName, shortFolder } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import {
  across,
  fitShares,
  folds,
  nextSession,
  paneLeast,
  sessionsOf,
  shownSplit,
  wholeSizes,
} from '@shared/split.ts';
import type { SplitSide, SplitWay } from '@shared/split.ts';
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
import { newSession, splitNew } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { useToolkitStore } from '@/store/toolkit-store.ts';
import {
  cellSize,
  fitTerminal,
  focusTerminal,
  lookForLinkAt,
  pasteIntoTerminal,
  showTerminal,
  terminalSelection,
} from '@/terminal/terminal-registry.ts';
import { SplitLine } from './SplitLine.tsx';
import { StateMarker } from './StateMarker.tsx';
import { ToolkitButton } from './ToolkitButton.tsx';
import { ToolkitPanel } from './ToolkitPanel.tsx';

/** What a pane knows about itself: whose it is, and where it sits in the split, if there is one. */
interface PaneProps {
  sessionId: SessionId;
  /** Its number among its split's panes, from 0, in pane order */
  index: number;
  /** True for the pane you are in */
  active: boolean;
  /** Which way the split's sides lie, or null with one pane */
  way: SplitWay | null;
  /** How many panes its split has. One with no split. */
  count: number;
  /** True when its top edge is the window's */
  atTop: boolean;
  /** True when this pane has a split but is the only one shown: you asked for that, or there is no room */
  single: boolean;
  /** True when it is the only one shown because you asked */
  alone: boolean;
}

const barButton =
  'rounded-sm p-0.5 text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus';

/** The right end of the pane bar: the only place a split adds anything to the window. */
function SplitButtons({
  index,
  way,
  count,
  single,
  alone,
}: Pick<PaneProps, 'index' | 'way' | 'count' | 'single' | 'alone'>) {
  const toggleAlone = useAppStore((state) => state.toggleAlone);
  const select = useAppStore((state) => state.select);

  return (
    <>
      {single && (
        // Several panes, one shown: which one this is, and the way to the next.
        <button
          type="button"
          aria-label="Show the next pane"
          title={`Show the next pane (this is ${index + 1} of ${count})`}
          data-pane-switch
          onClick={() => {
            const next = nextSession(useAppStore.getState());
            if (next !== null) {
              select(next);
              focusTerminal(next);
            }
          }}
          className={cn(
            barButton,
            'flex items-center gap-0.75',
            count === 2 && way === 'below' && 'flex-col',
          )}
        >
          {Array.from({ length: count }, (_, each) => (
            <span
              key={each}
              className={cn(
                'rounded-xs',
                count > 2 ? 'h-3.5 w-1.5' : way === 'below' ? 'h-1.5 w-3.5' : 'h-3.5 w-2.75',
                each === index ? 'bg-ink-muted' : 'border border-ink-faint',
              )}
            />
          ))}
        </button>
      )}
      <button
        type="button"
        aria-label="Split right"
        title="Split right (⌘D)"
        data-split-button="beside"
        onClick={() => void splitNew('beside')}
        className={barButton}
      >
        <Columns2 className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Split down"
        title="Split down (⇧⌘D)"
        data-split-button="below"
        onClick={() => void splitNew('below')}
        className={barButton}
      >
        <Rows2 className="size-4" />
      </button>
      {/* Folded for want of room, there is nothing to show alone and no room to show them all. */}
      {way !== null && (!single || alone) && (
        <button
          type="button"
          aria-label={alone ? 'Show all' : 'Show alone'}
          title={alone ? 'Show all (⇧⌘↩)' : 'Show alone (⇧⌘↩)'}
          data-show-alone
          onClick={toggleAlone}
          className={barButton}
        >
          {alone ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
      )}
    </>
  );
}

/** The strip above a terminal: which session this is, its current folder, and the split's buttons. */
function PaneBar({ sessionId, index, active, way, count, atTop, single, alone }: PaneProps) {
  const session = useAppStore((state) =>
    state.sessions.find((candidate) => candidate.id === sessionId),
  );
  const status = useAppStore((state) => state.statuses[sessionId]);
  const home = useAppStore((state) => state.home);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  // Only the bar in the window's top left corner has the traffic lights over it.
  const corner = !sidebarOpen && (index === 0 || single);

  return (
    <div
      className={cn(
        'flex h-13 shrink-0 items-center gap-2.5 border-b border-line pr-6',
        // A bar half way down the window is not a place to drag the window by.
        (atTop || single) && 'drag-region',
        // With the sidebar hidden, the traffic lights sit over this bar and need room.
        corner ? 'pl-22' : 'pl-6',
      )}
    >
      {corner && (
        <button
          type="button"
          aria-label="Show the sidebar"
          onClick={toggleSidebar}
          className={barButton}
        >
          <PanelLeft className="size-4" />
        </button>
      )}
      {session && (
        <>
          {/* The same mark as the session's row, so two agents in a split say which is which. */}
          <StateMarker
            state={(status ?? initialStatus(0)).state}
            mark={rowMark(session, status?.agent === true)}
          />
          <button
            type="button"
            title="Show another session here (⌘K)"
            data-pane-title
            // The pane is yours by the time this runs: pressing anywhere in a pane takes you into it.
            // In a split, what is chosen takes this pane's place in it.
            onClick={() => useAppStore.getState().openDialog({ kind: 'jump', here: way !== null })}
            className={cn(
              'truncate rounded-sm text-sm font-medium outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus',
              !active && 'text-ink-muted',
            )}
          >
            {sessionName(session, status ?? initialStatus(0))}
          </button>
          <Folder className="size-3.5 shrink-0 text-ink-faint" />
          <span className="truncate text-sm text-ink-faint">{shortFolder(session.cwd, home)}</span>
        </>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-4">
        {active && <ToolkitButton />}
        <SplitButtons index={index} way={way} count={count} single={single} alone={alone} />
      </div>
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

/** One session's terminal under its bar. With a split there are several of these. */
function Pane({ size, ...pane }: PaneProps & { size: number | null }) {
  const { sessionId, index, active } = pane;
  const select = useAppStore((state) => state.select);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  // While an edge or the line is being dragged the programs in the terminal are
  // not told a new size at every step: once, when it is let go.
  const dragging = useAppStore((state) => state.sidebarDrag !== null || state.splitDrag !== null);
  const needsYou = useAppStore((state) => {
    const status = state.statuses[sessionId];
    return status?.agent === true && status.state === 'needs-you';
  });
  const host = useRef<HTMLDivElement>(null);
  const [menuSubject, setMenuSubject] = useState<MenuSubject>({ link: null, selection: '' });

  useEffect(() => {
    if (host.current) {
      showTerminal(sessionId, host.current, useAppStore.getState().selectedId === sessionId);
    }
  }, [sessionId]);

  // Moving into a pane gives it the keys, however you moved: a click on its
  // bar, a shortcut, its row. Not while a dialog or the toolkit has them.
  useEffect(() => {
    const { dialog, view } = useAppStore.getState();
    if (active && view === 'terminal' && dialog === null && !useToolkitStore.getState().open) {
      focusTerminal(sessionId);
    }
    // Only becoming the pane you are in is the occasion.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Keep the terminal's rows and columns matched to the space it has.
  useEffect(() => {
    const element = host.current;
    if (!element || dragging) {
      return undefined;
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitTerminal(sessionId));
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [sessionId, sidebarOpen, dragging]);

  return (
    <section
      aria-label={active ? 'The pane you are in' : 'Another pane'}
      data-pane={index}
      data-pane-session={sessionId}
      data-pane-active={active ? 'true' : undefined}
      className="relative flex min-h-0 min-w-0 flex-col"
      // A size in whole points, or all the room that is left.
      style={{ flex: size === null ? '1 1 0' : `0 0 ${size}px` }}
      // Pressing anywhere in a pane takes you into it, before what was pressed does its own thing.
      onMouseDownCapture={() => {
        if (!active) {
          select(sessionId);
        }
      }}
    >
      <PaneBar {...pane} />
      {active && <ToolkitPanel />}
      <ContextMenu
        onOpenChange={(open) => {
          if (!open) {
            // Typing goes on where it was, whatever the menu did: at once, so
            // nothing typed lands in a menu that is still fading out, and again
            // after the menu has put the focus back where it thinks it belongs.
            focusTerminal(sessionId);
            requestAnimationFrame(() => focusTerminal(sessionId));
            return;
          }
          // The link is noted as the menu opens: the pointer leaves it for the menu.
          const pointed = useAppStore.getState().pointedLink;
          setMenuSubject({
            link: pointed?.sessionId === sessionId ? pointed.address : null,
            selection: terminalSelection(sessionId),
          });
        }}
      >
        <ContextMenuTrigger
          // The pane you are not in is dimmed, unless its session needs you.
          className={cn(
            'relative min-h-0 flex-1 px-6 pt-5 pb-4',
            !active && !needsYou && 'opacity-50',
          )}
          data-terminal-pane
          // Before the menu opens, so it opens knowing what is under the pointer.
          onContextMenuCapture={(event) => lookForLinkAt(sessionId, event.clientX, event.clientY)}
        >
          <div ref={host} className="size-full" data-terminal-host />
          <LinkAddress sessionId={sessionId} />
        </ContextMenuTrigger>
        <TerminalMenu sessionId={sessionId} subject={menuSubject} />
      </ContextMenu>
    </section>
  );
}

/** One side of a split: its panes, laid out the other way from the sides, with a line between each two. */
function Side({
  side,
  at,
  way,
  first,
  count,
  size,
  shares,
  room,
  least,
  selectedId,
}: {
  side: SplitSide;
  /** Its number among the sides, from 0 */
  at: number;
  /** Which way the sides lie. The panes of a side lie the other way. */
  way: SplitWay;
  /** The number its first pane has among all the split's panes */
  first: number;
  /** How many panes the split has */
  count: number;
  /** Its room along the way the sides lie, in whole points, or null for all that is left */
  size: number | null;
  /** Its panes' shares, as they are drawn */
  shares: ReadonlyArray<number>;
  /** The room its panes share, in points */
  room: number;
  /** The least a line may leave one of them */
  least: number;
  selectedId: SessionId | null;
}) {
  const list = useRef<HTMLDivElement>(null);
  const sizes = wholeSizes(shares, room);

  return (
    <div
      ref={list}
      data-side={at}
      className={cn('flex min-h-0 min-w-0', way === 'beside' ? 'flex-col' : 'flex-row')}
      // A size in whole points, or all the room that is left.
      style={{ flex: size === null ? '1 1 0' : `0 0 ${size}px` }}
    >
      {side.panes.map((pane, to) => (
        <Fragment key={pane.id}>
          {to > 0 && (
            <SplitLine
              list={list}
              way={across(way)}
              side={at}
              index={to - 1}
              shares={shares}
              room={room}
              least={least}
            />
          )}
          <Pane
            sessionId={pane.id}
            index={first + to}
            active={pane.id === selectedId}
            way={way}
            count={count}
            atTop={way === 'beside' ? to === 0 : at === 0}
            single={false}
            alone={false}
            // Whole points: a terminal drawn across half a point is drawn blurred.
            size={sizes[to] ?? null}
          />
        </Fragment>
      ))}
    </div>
  );
}

/** The space beside the sidebar: one pane, or the panes of a split with lines between them. */
export function TerminalPane() {
  const selectedId = useAppStore((state) => state.selectedId);
  // The split on screen: the one the session you are in belongs to.
  const split = useAppStore(shownSplit);
  const splitDrag = useAppStore((state) => state.splitDrag);
  const room = useAppStore((state) => state.paneRoom);
  const setPaneRoom = useAppStore((state) => state.setPaneRoom);
  // The focus log or the landscape lies over the panes. While one does, nothing here takes a key or a click.
  const covered = useAppStore((state) => state.view !== 'terminal');
  const area = useRef<HTMLElement>(null);

  // How much room there is decides whether the panes fit, and how far a line can go.
  useEffect(() => {
    const element = area.current;
    if (!element) {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      setPaneRoom({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [setPaneRoom]);

  // When what covered the panes goes away the keys go back to the terminal,
  // however it went: Esc, a click on a session, a shortcut. Not while a dialog
  // or the toolkit has them.
  useEffect(() => {
    const { dialog } = useAppStore.getState();
    if (!covered && selectedId && dialog === null && !useToolkitStore.getState().open) {
      focusTerminal(selectedId);
    }
    // Only the panes being uncovered is the occasion; choosing a session has its own.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [covered]);

  const way = split?.way ?? null;
  // A character's size goes with the font size, and so does how many panes fit.
  useAppStore((state) => state.settings.terminalFontSize);
  const cell = cellSize();
  // Too little room for every pane: the split folds to the pane you are in.
  const folded = split !== null && room !== null && folds(split, room, cell);
  const alone = split?.alone === true;
  const order = split === null ? [] : sessionsOf(split);
  const mine = selectedId === null ? -1 : order.indexOf(selectedId);

  // With room for all of them, each side has its share of the room along the
  // way the sides lie, and each pane its share of its side across it.
  const laidOut = (() => {
    if (split === null || room === null || folded || alone) {
      return null;
    }
    const beside = split.way === 'beside';
    const along = beside ? room.width : room.height;
    const over = beside ? room.height : room.width;
    const least = paneLeast(split.way, cell);
    const leastOver = paneLeast(across(split.way), cell);
    const shares = fitShares(
      splitDrag?.side === null ? splitDrag.shares : split.sides.map((side) => side.share),
      along,
      least,
    );
    const sizes = wholeSizes(shares, along);
    const sides = split.sides.map((side, at) => ({
      side,
      // The number its first pane has among all the panes.
      first: split.sides.slice(0, at).reduce((sum, earlier) => sum + earlier.panes.length, 0),
      size: sizes[at] ?? null,
      shares: fitShares(
        splitDrag?.side === at ? splitDrag.shares : side.panes.map((pane) => pane.share),
        over,
        leastOver,
      ),
    }));
    return { split, along, over, least, leastOver, shares, sides };
  })();

  return (
    <main
      ref={area}
      className={cn(
        'relative flex min-w-0 flex-1 bg-surface-terminal',
        way === 'below' ? 'flex-col' : 'flex-row',
      )}
      data-split={way ?? undefined}
      data-split-panes={split === null ? undefined : order.length}
      data-split-folded={folded ? 'true' : undefined}
      data-split-alone={alone ? 'true' : undefined}
      inert={covered}
    >
      {selectedId === null && (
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
      {selectedId !== null && laidOut === null && (
        <Pane
          key="single"
          sessionId={selectedId}
          index={Math.max(mine, 0)}
          active
          way={way}
          count={Math.max(order.length, 1)}
          atTop
          single={split !== null}
          alone={alone}
          size={null}
        />
      )}
      {laidOut?.sides.map(({ side, first, size, shares }, at) => (
        // A side keeps its place in the line: what changes in it is its panes.
        <Fragment key={at}>
          {at > 0 && (
            <SplitLine
              list={area}
              way={laidOut.split.way}
              side={null}
              index={at - 1}
              shares={laidOut.shares}
              room={laidOut.along}
              least={laidOut.least}
            />
          )}
          <Side
            side={side}
            at={at}
            way={laidOut.split.way}
            first={first}
            count={order.length}
            size={size}
            shares={shares}
            room={laidOut.over}
            least={laidOut.leastOver}
            selectedId={selectedId}
          />
        </Fragment>
      ))}
    </main>
  );
}
