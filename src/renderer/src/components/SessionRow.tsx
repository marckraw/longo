import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { rowMark } from '@shared/agents.ts';
import {
  automaticSessionName,
  SESSION_NAME_MAX,
  sessionDetail,
  sessionName,
} from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import { otherSessions, splitOf } from '@shared/split.ts';
import type { SessionId, SessionInfo } from '@shared/types.ts';
import { untouchedDetail } from '@shared/untouched.ts';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { askToCloseSession, jumpTo, moveSession, renameSession } from '@/lib/actions.ts';
import { categoryColour, categoryOf } from '@/lib/focus-actions.ts';
import { untouchedTimeOf } from '@/lib/untouched.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';
import { StateMarker } from './StateMarker.tsx';

/** Marks a drag as one of our sessions, so nothing else can be dropped on a group. */
export const SESSION_DRAG_TYPE = 'application/x-longo-session';
const NO_GROUP = 'no-group';

interface SessionRowProps {
  session: SessionInfo;
  /** Its place in the sidebar, counted from the top; the first nine get a shortcut */
  index: number;
}

/**
 * Gives a session's terminal the keys after a choice in a row's menu: at once,
 * and again once the menu has closed and put the focus back on the row.
 */
function typeIn(id: SessionId | null): void {
  if (id === null) {
    return;
  }
  focusTerminal(id);
  setTimeout(() => focusTerminal(id), FOCUS_AFTER_MS);
}

/** How long to wait before taking focus, so the menu that started the rename has let go of it. */
const FOCUS_AFTER_MS = 40;

/**
 * The name of a row, being typed. Enter or clicking away keeps it, Esc does
 * not. An empty name, or the automatic name left as it was, means: keep naming
 * this session automatically.
 */
function NameField({ session, automaticName }: { session: SessionInfo; automaticName: string }) {
  const setRenaming = useAppStore((state) => state.setRenaming);
  const [name, setName] = useState(session.givenName ?? automaticName);
  const field = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      field.current?.focus();
      field.current?.select();
    }, FOCUS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  const finish = (keep: boolean): void => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    const untouched = session.givenName === null && name.trim() === automaticName;
    if (keep && !untouched) {
      void renameSession(session.id, name);
    }
    setRenaming(null);
    focusTerminal(session.id);
  };

  return (
    <input
      ref={field}
      value={name}
      maxLength={SESSION_NAME_MAX}
      aria-label="Session name"
      data-session-name-field
      spellCheck={false}
      onChange={(event) => setName(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        // Keys typed into a name are not shortcuts for the row or the sidebar.
        event.stopPropagation();
        if (event.key === 'Enter') {
          finish(true);
        } else if (event.key === 'Escape') {
          finish(false);
        }
      }}
      className="-mx-1 -my-px w-[calc(100%+0.5rem)] rounded-sm border border-focus bg-surface-terminal px-1 text-sm font-semibold text-ink outline-none"
    />
  );
}

export function SessionRow({ session, index }: SessionRowProps) {
  const status = useAppStore((state) => state.statuses[session.id]) ?? initialStatus(0);
  const selected = useAppStore((state) => state.selectedId === session.id);
  // On screen in a pane you are not in. The box around the split's rows says so.
  const beside = useAppStore((state) => otherSessions(state).includes(session.id));
  // The split this session is in, if any: going to any of its sessions shows all of them.
  const split = useAppStore((state) => splitOf(state.splits, session.id));
  const takeOut = useAppStore((state) => state.takeOut);
  const dragging = useAppStore((state) => state.drag.sessionId === session.id);
  const groups = useAppStore((state) => state.groups);
  const now = useAppStore((state) => state.now);
  const home = useAppStore((state) => state.home);
  const select = useAppStore((state) => state.select);
  const openDialog = useAppStore((state) => state.openDialog);
  const setDrag = useAppStore((state) => state.setDrag);
  const renaming = useAppStore((state) => state.renamingId === session.id);
  const setRenaming = useAppStore((state) => state.setRenaming);

  // The colour of the running focus's category, if this session is linked to that focus.
  const linkedColour = useAppStore((state) => {
    const { current, categories } = state.focus;
    if (!current?.links.some((link) => link.sessionId === session.id)) {
      return null;
    }
    return categoryColour(categoryOf(categories, current.categoryId)?.colour);
  });

  // Gone untouched for longer than Settings allows: the row says for how long, in place of what it did last.
  const untouched = useAppStore((state) => {
    const forMs = untouchedTimeOf(state, session.id);
    return forMs === null ? null : untouchedDetail(forMs);
  });

  const needsYou = status.agent && status.state === 'needs-you';
  const failed = status.state === 'failed';

  const startDrag = (event: DragEvent<HTMLButtonElement>): void => {
    event.dataTransfer.setData(SESSION_DRAG_TYPE, session.id);
    event.dataTransfer.effectAllowed = 'move';
    setDrag({ sessionId: session.id, over: null });
  };

  const rowClass = cn(
    'relative flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left outline-none',
    'focus-visible:ring-2 focus-visible:ring-focus',
    needsYou
      ? 'bg-state-needs-you-wash'
      : selected
        ? 'bg-surface-selected'
        : 'hover:bg-surface-selected/50',
    needsYou && selected && 'ring-1 ring-state-needs-you/60 ring-inset',
    dragging && 'opacity-30',
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          // A row is a button, except while its name is being typed: a text
          // field cannot sit inside a button.
          renaming ? (
            <div data-session-row={session.id} className={rowClass} />
          ) : (
            <button
              type="button"
              draggable
              data-session-row={session.id}
              aria-current={selected ? 'true' : undefined}
              data-beside={beside ? 'true' : undefined}
              data-paired={split?.way}
              data-untouched={untouched === null ? undefined : 'true'}
              onDragStart={startDrag}
              onDragEnd={() => setDrag({ sessionId: null, over: null })}
              onClick={() => {
                select(session.id);
                focusTerminal(session.id);
              }}
              onDoubleClick={() => setRenaming(session.id)}
              className={rowClass}
            />
          )
        }
      >
        {linkedColour !== null && (
          // A short bar at the sidebar's edge: this session is part of the focus.
          <span
            className="absolute top-3 bottom-3 -left-1.75 w-0.75 rounded-sm"
            style={{ background: linkedColour }}
            data-focus-linked
          />
        )}
        <StateMarker
          state={status.state}
          mark={rowMark(session, status.agent)}
          quiet={untouched !== null}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {renaming ? (
            <NameField session={session} automaticName={automaticSessionName(session, status)} />
          ) : (
            <span className="truncate text-sm font-semibold text-ink" data-session-name>
              {sessionName(session, status)}
            </span>
          )}
          <span
            data-session-detail
            className={cn(
              'text-xs',
              needsYou ? 'line-clamp-2 text-state-needs-you' : 'truncate',
              failed ? 'text-state-failed' : !needsYou && 'text-ink-muted',
            )}
          >
            {untouched ?? sessionDetail(session, status, now, home)}
          </span>
        </span>
        {index < 9 && (
          <span className="shrink-0 font-keys text-xs/5 font-medium text-ink-faint">
            ⌘{index + 1}
          </span>
        )}
      </ContextMenuTrigger>

      <ContextMenuContent className="w-52">
        <ContextMenuItem onClick={() => setRenaming(session.id)}>Rename…</ContextMenuItem>
        {session.givenName !== null && (
          <ContextMenuItem onClick={() => void renameSession(session.id, null)}>
            Use automatic name
          </ContextMenuItem>
        )}
        {/* In a new pane next to the session you are in. That one cannot go beside itself. */}
        <ContextMenuItem
          disabled={selected}
          onClick={() => void jumpTo(session.id, 'beside').then(() => typeIn(session.id))}
        >
          Open beside
        </ContextMenuItem>
        <ContextMenuItem
          disabled={selected}
          onClick={() => void jumpTo(session.id, 'below').then(() => typeIn(session.id))}
        >
          Open below
        </ContextMenuItem>
        {split !== null && (
          <ContextMenuItem
            onClick={() => {
              takeOut(session.id);
              typeIn(useAppStore.getState().selectedId);
            }}
          >
            Take out of the split
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuSub>
          <ContextMenuSubTrigger>Move to group</ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-48">
            <ContextMenuRadioGroup
              value={session.groupId ?? NO_GROUP}
              onValueChange={(value: string) => {
                void moveSession(session.id, value === NO_GROUP ? null : value);
              }}
            >
              <ContextMenuRadioItem value={NO_GROUP}>No group</ContextMenuRadioItem>
              {groups.length > 0 && <ContextMenuSeparator />}
              {groups.map((group) => (
                <ContextMenuRadioItem key={group.id} value={group.id}>
                  <span className="truncate">{group.name}</span>
                </ContextMenuRadioItem>
              ))}
            </ContextMenuRadioGroup>
            <ContextMenuSeparator />
            <ContextMenuItem
              onClick={() => openDialog({ kind: 'new-group', sessionIds: [session.id] })}
            >
              New group…
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => void askToCloseSession(session.id)}>
          Close session
          <ContextMenuShortcut className="font-keys">⌘W</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
