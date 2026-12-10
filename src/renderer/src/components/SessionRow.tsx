import type { DragEvent } from 'react';
import { sessionDetail, sessionName } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import type { SessionInfo } from '@shared/types.ts';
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
import { closeSession, moveSession } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { focusTerminal } from '@/terminal/terminal-registry.ts';
import { StateMarker } from './StateMarker.tsx';

/** Marks a drag as one of our sessions, so nothing else can be dropped on a group. */
export const SESSION_DRAG_TYPE = 'application/x-terminal-app-session';
const NO_GROUP = 'no-group';

interface SessionRowProps {
  session: SessionInfo;
  /** Its place in the sidebar, counted from the top; the first nine get a shortcut */
  index: number;
}

export function SessionRow({ session, index }: SessionRowProps) {
  const status = useAppStore((state) => state.statuses[session.id]) ?? initialStatus(0);
  const selected = useAppStore((state) => state.selectedId === session.id);
  const dragging = useAppStore((state) => state.drag.sessionId === session.id);
  const groups = useAppStore((state) => state.groups);
  const now = useAppStore((state) => state.now);
  const home = useAppStore((state) => state.home);
  const select = useAppStore((state) => state.select);
  const openDialog = useAppStore((state) => state.openDialog);
  const setDrag = useAppStore((state) => state.setDrag);

  const needsYou = status.agent && status.state === 'needs-you';
  const failed = status.agent && status.state === 'failed';

  const startDrag = (event: DragEvent<HTMLButtonElement>): void => {
    event.dataTransfer.setData(SESSION_DRAG_TYPE, session.id);
    event.dataTransfer.effectAllowed = 'move';
    setDrag({ sessionId: session.id, over: null });
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <button
            type="button"
            draggable
            data-session-row={session.id}
            aria-current={selected ? 'true' : undefined}
            onDragStart={startDrag}
            onDragEnd={() => setDrag({ sessionId: null, over: null })}
            onClick={() => {
              select(session.id);
              focusTerminal(session.id);
            }}
            className={cn(
              'flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left outline-none',
              'focus-visible:ring-2 focus-visible:ring-focus',
              needsYou
                ? 'bg-state-needs-you-wash'
                : selected
                  ? 'bg-surface-selected'
                  : 'hover:bg-surface-selected/50',
              needsYou && selected && 'ring-1 ring-state-needs-you/60 ring-inset',
              dragging && 'opacity-30',
            )}
          />
        }
      >
        <StateMarker state={status.state} agent={status.agent} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold text-ink">
            {sessionName(session, status)}
          </span>
          <span
            className={cn(
              'text-xs',
              needsYou ? 'line-clamp-2 text-state-needs-you' : 'truncate',
              failed ? 'text-state-failed' : !needsYou && 'text-ink-muted',
            )}
          >
            {sessionDetail(session, status, now, home)}
          </span>
        </span>
        {index < 9 && (
          <span className="shrink-0 font-keys text-xs/5 font-medium text-ink-faint">
            ⌘{index + 1}
          </span>
        )}
      </ContextMenuTrigger>

      <ContextMenuContent className="w-52">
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
        <ContextMenuItem onClick={() => void closeSession(session.id)}>
          Close session
          <ContextMenuShortcut className="font-keys">⌘W</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
