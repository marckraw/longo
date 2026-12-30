import { BrushCleaning, FolderPlus, PanelLeft, Plus, Search, TriangleAlert } from 'lucide-react';
import type { DragEvent, ReactNode } from 'react';
import { listedUnits, placeOf, shownSplit } from '@shared/split.ts';
import type { Group, GroupId, SessionInfo } from '@shared/types.ts';
import { unsavedWords } from '@shared/unsaved.ts';
import { tidyLine } from '@shared/untouched.ts';
import { moveSession, newSession } from '@/lib/actions.ts';
import { untouchedCount } from '@/lib/untouched.ts';
import { cn } from '@/lib/utils';
import { orderedSessions, useAppStore } from '@/store/app-store.ts';
import { FocusStrip } from './FocusStrip.tsx';
import { GroupHeading } from './GroupHeading.tsx';
import { SESSION_DRAG_TYPE, SessionRow } from './SessionRow.tsx';

type DropTarget = GroupId | 'ungrouped';

function isSession(event: DragEvent<HTMLDivElement>): boolean {
  return event.dataTransfer.types.includes(SESSION_DRAG_TYPE);
}

/** An area a dragged session can be dropped on: one group, or the space for sessions with no group. */
function DropZone({
  target,
  className,
  children,
}: {
  target: DropTarget;
  className?: string;
  children: ReactNode;
}) {
  const setDrag = useAppStore((state) => state.setDrag);

  return (
    <div
      data-drop-zone={target}
      className={className}
      onDragOver={(event) => {
        if (!isSession(event)) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const { drag } = useAppStore.getState();
        if (drag.over !== target) {
          setDrag({ ...drag, over: target });
        }
      }}
      onDrop={(event) => {
        if (!isSession(event)) {
          return;
        }
        event.preventDefault();
        const id = event.dataTransfer.getData(SESSION_DRAG_TYPE);
        setDrag({ sessionId: null, over: null });
        void moveSession(id, target === 'ungrouped' ? null : target);
      }}
    >
      {children}
    </div>
  );
}

/** The line that shows where a dragged session will land. */
function LandingLine() {
  return (
    <div className="px-2 py-0.5">
      <div className="h-0.5 rounded-full bg-focus" />
    </div>
  );
}

/**
 * The rows of one section. The sessions of a split are drawn as one unit: a
 * thin box around their rows, which says which go together without a mark on
 * any of them. While the split is on screen the box is filled, a little.
 */
function Rows({
  sessions,
  indexOf,
}: {
  sessions: Array<SessionInfo>;
  indexOf: (session: SessionInfo) => number;
}) {
  const splits = useAppStore((state) => state.splits);
  const shown = useAppStore((state) => shownSplit(state));
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const units = listedUnits(
    sessions.map((session) => session.id),
    splits,
  );

  return units.map((unit) => {
    const rows = unit.flatMap((id) => byId.get(id) ?? []);
    const [first] = rows;
    if (first === undefined) {
      return null;
    }
    if (rows.length === 1) {
      return <SessionRow key={first.id} session={first} index={indexOf(first)} />;
    }
    return (
      <div
        key={first.id}
        role="group"
        aria-label="Shown together"
        data-pair
        className={cn(
          'flex flex-col gap-0.5 rounded-lg ring-1 ring-line',
          shown !== null && placeOf(shown, first.id) !== null && 'bg-surface-selected/40',
        )}
      >
        {rows.map((session) => (
          <SessionRow key={session.id} session={session} index={indexOf(session)} />
        ))}
      </div>
    );
  });
}

function GroupSection({
  group,
  sessions,
  indexOf,
}: {
  group: Group;
  sessions: Array<SessionInfo>;
  indexOf: (session: SessionInfo) => number;
}) {
  const over = useAppStore((state) => state.drag.over === group.id);
  const needsYou = useAppStore((state) =>
    sessions.some((session) => {
      const status = state.statuses[session.id];
      return status?.agent === true && status.state === 'needs-you';
    }),
  );

  return (
    <DropZone target={group.id} className="flex flex-col gap-0.5">
      <GroupHeading
        group={group}
        sessionCount={sessions.length}
        needsYou={needsYou}
        dropTarget={over}
      />
      {!group.collapsed && <Rows sessions={sessions} indexOf={indexOf} />}
      {!group.collapsed && sessions.length === 0 && !over && (
        <p className="py-1.5 pr-3 pl-7 text-xs text-ink-faint">
          No sessions yet. Drag one here, or press + on the heading to start one.
        </p>
      )}
      {over && <LandingLine />}
    </DropZone>
  );
}

function FootAction({
  icon,
  label,
  keys,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  keys: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-ink-muted outline-none hover:bg-surface-selected/50 hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
    >
      {icon}
      <span className="flex-1">{label}</span>
      <span className="font-keys text-xs/5 font-medium text-ink-faint">{keys}</span>
    </button>
  );
}

/** Says what could not be saved, for as long as it is not. */
function SaveFailedNotice({ words }: { words: string }) {
  return (
    <div
      role="alert"
      className="mx-3 mb-3 flex items-start gap-2.5 rounded-lg bg-state-failed-wash p-3"
    >
      <TriangleAlert className="mt-px size-4 shrink-0 text-state-failed" />
      <div className="flex flex-col items-start gap-1.5">
        <p className="text-xs text-ink">{words}</p>
        <button
          type="button"
          onClick={() => void window.api.saves.retry()}
          className="rounded-sm text-sm font-medium text-state-failed outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

/**
 * One line that says how many sessions have gone untouched, and opens the list
 * to tidy from. It is there only while there is at least one.
 */
function TidyLine() {
  const count = useAppStore(untouchedCount);
  const openDialog = useAppStore((state) => state.openDialog);
  if (count === 0) {
    return null;
  }
  return (
    <div className="shrink-0 px-3 pb-2">
      <button
        type="button"
        data-tidy-line
        onClick={() => openDialog({ kind: 'tidy' })}
        className="flex w-full items-center gap-2.5 rounded-lg border border-line bg-surface-raised px-3 py-2 text-left text-sm outline-none hover:bg-surface-selected/60 focus-visible:ring-2 focus-visible:ring-focus"
      >
        <BrushCleaning className="size-4 shrink-0 text-ink-muted" />
        <span className="min-w-0 flex-1 truncate text-ink">{tidyLine(count)}</span>
        <span className="shrink-0 text-xs font-medium text-ink-muted">Tidy up</span>
      </button>
    </div>
  );
}

export function Sidebar() {
  const sessions = useAppStore((state) => state.sessions);
  const groups = useAppStore((state) => state.groups);
  const unsaved = useAppStore((state) => unsavedWords(state.unsaved));
  const dragging = useAppStore((state) => state.drag.sessionId !== null);
  const overUngrouped = useAppStore((state) => state.drag.over === 'ungrouped');
  const openDialog = useAppStore((state) => state.openDialog);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  // As wide as you made it, or as wide as you are making it right now.
  const width = useAppStore((state) => state.sidebarDrag ?? state.settings.sidebarWidth);

  const splits = useAppStore((state) => state.splits);
  const ordered = orderedSessions(sessions, groups, splits);
  const indexOf = (session: SessionInfo): number => ordered.indexOf(session);
  const known = new Set(groups.map((group) => group.id));
  const ungrouped = ordered.filter(
    (session) => session.groupId === null || !known.has(session.groupId),
  );

  return (
    <aside
      className="flex shrink-0 flex-col border-r border-line bg-surface-sidebar"
      style={{ width }}
      aria-label="Sessions"
    >
      {/* The traffic lights sit in this bar, so it is also where the window is dragged from. */}
      <div className="flex h-13 shrink-0 items-center justify-end px-4 drag-region">
        <button
          type="button"
          aria-label="Hide the sidebar"
          onClick={toggleSidebar}
          className="rounded-sm p-0.5 text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
        >
          <PanelLeft className="size-4" />
        </button>
      </div>

      {/* What you are focusing on comes before every session. */}
      <div className="shrink-0 px-3 pb-2">
        <FocusStrip />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pt-2 pb-3">
        <DropZone
          target="ungrouped"
          className={cn(
            'flex flex-col gap-0.5',
            ungrouped.length === 0 && (dragging ? 'min-h-8' : 'hidden'),
          )}
        >
          <Rows sessions={ungrouped} indexOf={indexOf} />
          {overUngrouped && <LandingLine />}
        </DropZone>
        {groups.map((group) => (
          <GroupSection
            key={group.id}
            group={group}
            sessions={ordered.filter((session) => session.groupId === group.id)}
            indexOf={indexOf}
          />
        ))}
      </div>

      {unsaved !== null && <SaveFailedNotice words={unsaved} />}
      <TidyLine />

      <div className="flex shrink-0 flex-col border-t border-line px-3 py-2">
        <FootAction
          icon={<Plus className="size-4" />}
          label="New session"
          keys="⌘T"
          onClick={() => void newSession(null)}
        />
        <FootAction
          icon={<FolderPlus className="size-4" />}
          label="New group"
          keys="⇧⌘N"
          onClick={() => openDialog({ kind: 'new-group', sessionIds: [] })}
        />
        <FootAction
          icon={<Search className="size-4" />}
          label="Jump to a session"
          keys="⌘K"
          onClick={() => openDialog({ kind: 'jump', here: false })}
        />
      </div>
    </aside>
  );
}
