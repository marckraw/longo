// What the window knows. Sessions and groups come from the main process and are
// only ever replaced whole; everything else here is the window's own.

import { create } from 'zustand';
import type { AppState } from '@shared/ipc.ts';
import { initialStatus, reduceStatus } from '@shared/session-state.ts';
import type { SessionSignal, SessionStatus } from '@shared/session-state.ts';
import type { Group, GroupId, SessionId, SessionInfo } from '@shared/types.ts';

export type OpenDialog =
  | { kind: 'new-group'; sessionIds: Array<SessionId> }
  | { kind: 'edit-group'; groupId: GroupId }
  | { kind: 'close-all'; groupId: GroupId }
  | null;

interface Store {
  sessions: Array<SessionInfo>;
  groups: Array<Group>;
  saveFailed: boolean;
  home: string;
  selectedId: SessionId | null;
  statuses: Record<SessionId, SessionStatus>;
  dialog: OpenDialog;
  sidebarOpen: boolean;
  /** The clock the rows read, so "2 min" stays current */
  now: number;
  /** A session that was just asked for and should be selected once it exists */
  pendingId: SessionId | null;
  /** The session being dragged, and what it is over: a group, 'ungrouped', or nothing */
  drag: { sessionId: SessionId | null; over: GroupId | 'ungrouped' | null };

  applyState: (state: AppState) => void;
  select: (id: SessionId | null) => void;
  signal: (id: SessionId, signal: SessionSignal) => void;
  setStatus: (id: SessionId, status: SessionStatus) => void;
  tick: (now: number) => void;
  openDialog: (dialog: OpenDialog) => void;
  toggleSidebar: () => void;
  setDrag: (drag: Store['drag']) => void;
}

/** Sessions in the order the sidebar lists them: ungrouped first, then group by group. */
export function orderedSessions(
  sessions: Array<SessionInfo>,
  groups: Array<Group>,
): Array<SessionInfo> {
  const byAge = [...sessions].sort((a, b) => a.createdAt - b.createdAt);
  const known = new Set(groups.map((group) => group.id));
  const ungrouped = byAge.filter(
    (session) => session.groupId === null || !known.has(session.groupId),
  );
  const grouped = groups.flatMap((group) =>
    byAge.filter((session) => session.groupId === group.id),
  );
  return [...ungrouped, ...grouped];
}

export const useAppStore = create<Store>((set, get) => ({
  sessions: [],
  groups: [],
  saveFailed: false,
  home: '',
  selectedId: null,
  statuses: {},
  dialog: null,
  sidebarOpen: true,
  now: Date.now(),
  pendingId: null,
  drag: { sessionId: null, over: null },

  applyState: (state) => {
    const { selectedId, statuses, pendingId } = get();
    const now = Date.now();
    const nextStatuses: Record<SessionId, SessionStatus> = {};
    for (const session of state.sessions) {
      const status = statuses[session.id] ?? initialStatus(now);
      nextStatuses[session.id] = reduceStatus(
        status,
        { type: 'foreground', foreground: session.foreground },
        now,
      );
    }
    const ordered = orderedSessions(state.sessions, state.groups);
    const arrived = pendingId !== null && ordered.some((session) => session.id === pendingId);
    const wanted = arrived ? pendingId : selectedId;
    const stillThere = ordered.some((session) => session.id === wanted);
    set({
      pendingId: arrived ? null : pendingId,
      sessions: state.sessions,
      groups: state.groups,
      saveFailed: state.saveFailed,
      home: state.home,
      statuses: nextStatuses,
      selectedId: stillThere ? wanted : (ordered.at(-1)?.id ?? null),
    });
  },

  select: (id) => {
    const exists = id === null || get().sessions.some((session) => session.id === id);
    set(exists ? { selectedId: id, pendingId: null } : { pendingId: id });
  },

  signal: (id, signal) => {
    const current = get().statuses[id];
    if (!current) {
      return;
    }
    const next = reduceStatus(current, signal, Date.now());
    if (next !== current) {
      set({ statuses: { ...get().statuses, [id]: next } });
    }
  },

  setStatus: (id, status) => set({ statuses: { ...get().statuses, [id]: status } }),

  tick: (now) => {
    const statuses = { ...get().statuses };
    for (const [id, status] of Object.entries(statuses)) {
      statuses[id] = reduceStatus(status, { type: 'tick' }, now);
    }
    set({ statuses, now });
  },

  openDialog: (dialog) => set({ dialog }),
  toggleSidebar: () => set({ sidebarOpen: !get().sidebarOpen }),
  setDrag: (drag) => set({ drag }),
}));
