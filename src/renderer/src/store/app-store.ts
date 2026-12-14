// What the window knows. Sessions and groups come from the main process and are
// only ever replaced whole; everything else here is the window's own.

import { create } from 'zustand';
import type { Focus, FocusLink, FocusState } from '@shared/focus.ts';
import type { AppState, Settings } from '@shared/ipc.ts';
import { initialStatus, reduceStatus } from '@shared/session-state.ts';
import type { SessionSignal, SessionStatus } from '@shared/session-state.ts';
import { SIDEBAR } from '@shared/sidebar.ts';
import type { Group, GroupId, SessionId, SessionInfo } from '@shared/types.ts';

/** The link the pointer is on: whose terminal it is in, where it goes, and which corner says so. */
export interface PointedAt {
  sessionId: SessionId;
  address: string;
  side: 'left' | 'right';
}

/** A focus that has just ended, for the dialog that asks what is next. */
export interface EndedFocus {
  name: string;
  tags: Array<string>;
  categoryId: string | null;
  links: Array<FocusLink>;
  minutes: number;
  /** How long it lasted, as it went into the log */
  spentMs: number;
}

export type OpenDialog =
  | { kind: 'new-group'; sessionIds: Array<SessionId> }
  /** Say what you are focusing on. `asked`: the app opened it. `ended`: a focus has just ended. */
  | { kind: 'focus'; asked: boolean; ended: EndedFocus | null }
  /** Change a focus, the running one or one in the log */
  | { kind: 'edit-focus'; focusId: string }
  /** The focus ran well over its time: was that time part of it? */
  | { kind: 'focus-over' }
  | { kind: 'categories' }
  | { kind: 'edit-group'; groupId: GroupId }
  | { kind: 'close-all'; groupId: GroupId }
  | { kind: 'close-session'; sessionId: SessionId }
  | { kind: 'settings' }
  | { kind: 'jump' }
  | null;

interface Store {
  sessions: Array<SessionInfo>;
  groups: Array<Group>;
  saveFailed: boolean;
  home: string;
  settings: Settings;
  /** The running focus, the categories, and since when there has been no focus */
  focus: FocusState;
  /** The focuses that have ended, newest first. Read again whenever the log changes. */
  focusLog: Array<Focus>;
  /** "Not now" holds the focus question off until then, in ms */
  focusSnoozedUntil: number;
  /** What fills the space beside the sidebar: the terminal, or the focus log or the landscape over it */
  view: 'terminal' | 'focus-log' | 'landscape';
  selectedId: SessionId | null;
  /** When you were last in each session, in ms. Jump lists the most recent first. */
  seenAt: Record<SessionId, number>;
  statuses: Record<SessionId, SessionStatus>;
  dialog: OpenDialog;
  /** The session whose name is being typed in its row, or null */
  renamingId: SessionId | null;
  sidebarOpen: boolean;
  /** The sidebar's width while its edge is being dragged, or null when it is not */
  sidebarDrag: number | null;
  /** The link the pointer is on in a session's terminal, or null */
  pointedLink: PointedAt | null;
  /** The clock the rows read, so "2 min" stays current */
  now: number;
  /** A session that was just asked for and should be selected once it exists */
  pendingId: SessionId | null;
  /** Sessions whose status a QA run has pinned */
  pinned: Array<SessionId>;
  /** The session being dragged, and what it is over: a group, 'ungrouped', or nothing */
  drag: { sessionId: SessionId | null; over: GroupId | 'ungrouped' | null };

  applyState: (state: AppState) => void;
  select: (id: SessionId | null) => void;
  signal: (id: SessionId, signal: SessionSignal) => void;
  /**
   * Fixes a session's status so that nothing changes it. Only QA runs use this:
   * a real agent cannot be made to "need you" on command, so a run pins the
   * state it wants to photograph.
   */
  pinStatus: (id: SessionId, status: SessionStatus) => void;
  tick: (now: number) => void;
  pointAtLink: (link: PointedAt | null) => void;
  setFocusLog: (log: Array<Focus>) => void;
  snoozeFocus: (until: number) => void;
  showView: (view: Store['view']) => void;
  openDialog: (dialog: OpenDialog) => void;
  setRenaming: (id: SessionId | null) => void;
  toggleSidebar: () => void;
  setSidebarDrag: (width: number | null) => void;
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
  // Until the main process says what they are.
  settings: {
    resumeAgents: true,
    tellWhenNeeded: true,
    sidebarWidth: SIDEBAR.usual,
    askFocus: true,
  },
  focus: { current: null, categories: [], withoutSince: Date.now(), version: -1 },
  focusLog: [],
  focusSnoozedUntil: 0,
  view: 'terminal',
  selectedId: null,
  seenAt: {},
  statuses: {},
  dialog: null,
  renamingId: null,
  sidebarOpen: true,
  sidebarDrag: null,
  pointedLink: null,
  now: Date.now(),
  pendingId: null,
  pinned: [],
  drag: { sessionId: null, over: null },

  applyState: (state) => {
    const { selectedId, statuses, pendingId, pinned, focus, focusSnoozedUntil } = get();
    // "Not now" was about the question then. A focus started since is a new one.
    const started = state.focus.current !== null && state.focus.current.id !== focus.current?.id;
    const now = Date.now();
    const nextStatuses: Record<SessionId, SessionStatus> = {};
    for (const session of state.sessions) {
      const status = statuses[session.id] ?? initialStatus(now);
      if (pinned.includes(session.id)) {
        nextStatuses[session.id] = status;
        continue;
      }
      const running = reduceStatus(
        status,
        { type: 'foreground', foreground: session.foreground },
        now,
      );
      nextStatuses[session.id] = reduceStatus(
        running,
        { type: 'record', says: session.agentSays },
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
      settings: state.settings,
      focus: state.focus,
      focusSnoozedUntil: started ? 0 : focusSnoozedUntil,
      statuses: nextStatuses,
      selectedId: stillThere ? wanted : (ordered.at(-1)?.id ?? null),
    });
  },

  select: (id) => {
    const exists = id === null || get().sessions.some((session) => session.id === id);
    // Going to a session is going to its terminal, whatever was over it.
    set(
      exists
        ? { selectedId: id, pendingId: null, view: 'terminal' }
        : { pendingId: id, view: 'terminal' },
    );
  },

  signal: (id, signal) => {
    const current = get().statuses[id];
    if (!current || get().pinned.includes(id)) {
      return;
    }
    const next = reduceStatus(current, signal, Date.now());
    if (next !== current) {
      set({ statuses: { ...get().statuses, [id]: next } });
    }
  },

  pinStatus: (id, status) =>
    set({ statuses: { ...get().statuses, [id]: status }, pinned: [...get().pinned, id] }),

  tick: (now) => {
    const statuses = { ...get().statuses };
    const { pinned } = get();
    for (const [id, status] of Object.entries(statuses)) {
      if (!pinned.includes(id)) {
        statuses[id] = reduceStatus(status, { type: 'tick' }, now);
      }
    }
    set({ statuses, now });
  },

  openDialog: (dialog) => set({ dialog }),
  setRenaming: (renamingId) => set({ renamingId }),
  toggleSidebar: () => set({ sidebarOpen: !get().sidebarOpen }),
  setSidebarDrag: (sidebarDrag) => set({ sidebarDrag }),
  pointAtLink: (pointedLink) => set({ pointedLink }),
  setFocusLog: (focusLog) => set({ focusLog }),
  snoozeFocus: (focusSnoozedUntil) => set({ focusSnoozedUntil }),
  showView: (view) => set({ view }),
  setDrag: (drag) => set({ drag }),
}));

// You were in a session until the moment you left it, however that happened:
// a click, a shortcut, a jump, or the session before it ending.
useAppStore.subscribe((state, before) => {
  const left = before.selectedId;
  if (left !== null && left !== state.selectedId) {
    useAppStore.setState({ seenAt: { ...state.seenAt, [left]: Date.now() } });
  }
});
