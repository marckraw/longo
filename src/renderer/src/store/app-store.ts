// What the window knows. Sessions and groups come from the main process and are
// only ever replaced whole; everything else here is the window's own.

import { create } from 'zustand';
import type { Focus, FocusLink, FocusState } from '@shared/focus.ts';
import { FONT_SIZE } from '@shared/font-size.ts';
import type { AppState, Settings } from '@shared/ipc.ts';
import { initialStatus, reduceStatus } from '@shared/session-state.ts';
import type { SessionSignal, SessionStatus } from '@shared/session-state.ts';
import { SIDEBAR } from '@shared/sidebar.ts';
import {
  choose,
  goToward,
  inOneSection,
  listedUnits,
  openNextTo,
  putHere,
  restoredSplits,
  takenOut,
  toggleAlone,
  withoutEnded,
  withShares,
} from '@shared/split.ts';
import type { Room, Split, SplitWay, Toward } from '@shared/split.ts';
import type { Group, GroupId, SessionId, SessionInfo } from '@shared/types.ts';
import type { Unsaved } from '@shared/unsaved.ts';
import { UNTOUCHED_AFTER_DEFAULT } from '@shared/untouched.ts';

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
  /** Closing this session would cut something off. `warning` says what. */
  | { kind: 'close-session'; sessionId: SessionId; warning: string }
  | { kind: 'settings' }
  /** The sessions that have gone untouched, to close or keep */
  | { kind: 'tidy' }
  /** Jump to a session. `here`: opened from a pane's name, so what is chosen takes that pane's place in its split. */
  | { kind: 'jump'; here: boolean }
  | null;

/** A line of the split on screen while it is being dragged: which one, and the shares it has given so far. */
export interface SplitDrag {
  /** The side whose panes the line lies between, or null for a line between two sides */
  side: number | null;
  /** The line after the thing with this number */
  index: number;
  shares: ReadonlyArray<number>;
}

interface Store {
  sessions: Array<SessionInfo>;
  groups: Array<Group>;
  unsaved: Unsaved;
  home: string;
  settings: Settings;
  /**
   * How many changes to the settings the window has made that the main process
   * has not yet answered. Until it has, what it says about the settings is older.
   */
  settingsUnanswered: number;
  /** The running focus, the categories, and since when there has been no focus */
  focus: FocusState;
  /** The focuses that have ended, newest first. Read again whenever the log changes. */
  focusLog: Array<Focus>;
  /** "Not now" holds the focus question off until then, in ms */
  focusSnoozedUntil: number;
  /** What fills the space beside the sidebar: the terminal, or the focus log or the landscape over it */
  view: 'terminal' | 'focus-log' | 'landscape';
  /** The session you are in: the one that takes what you type */
  selectedId: SessionId | null;
  /** The splits: sessions that are shown together. The one on screen is the split of the session you are in. */
  splits: ReadonlyArray<Split>;
  /** The line between panes that is being dragged, or null when none is */
  splitDrag: SplitDrag | null;
  /** The space the panes share, in points, or null before it is known */
  paneRoom: Room | null;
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
  /** If that session was asked for as a new pane, which way; null if it takes the pane you are in */
  pendingWay: SplitWay | null;
  /** Sessions whose status a QA run has pinned */
  pinned: Array<SessionId>;
  /** The session being dragged, and what it is over: a group, 'ungrouped', or nothing */
  drag: { sessionId: SessionId | null; over: GroupId | 'ungrouped' | null };

  applyState: (state: AppState) => void;
  /** Goes to a session. Its split, if it has one, is shown with it. */
  select: (id: SessionId | null) => void;
  /** Shows a session in a new pane next to the one you are in, making the split if there is none, and goes there */
  openNextTo: (id: SessionId, way: SplitWay) => void;
  /** Shows a session in the pane you are in, in place of the one that is there */
  putHere: (id: SessionId) => void;
  /** Shows only the pane you are in, or all of them again. The split is kept. */
  toggleAlone: () => void;
  /** Takes a session out of its split. The others stay together. */
  takeOut: (id: SessionId) => void;
  /** Goes to the pane that lies that way */
  goToward: (to: Toward) => void;
  /** Gives the sides of the split on screen, or the panes of one side, new shares. It ends a drag. */
  setSplitShares: (side: number | null, shares: ReadonlyArray<number>) => void;
  setSplitDrag: (drag: SplitDrag | null) => void;
  setPaneRoom: (room: Room) => void;
  /** Puts back the splits there were before a restart, with the sessions that came back */
  restoreSplits: (splits: ReadonlyArray<Split>) => void;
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

/**
 * Says which section of the sidebar a session is in: its group, or null for
 * none, as a group that is gone counts. Undefined for a session that is not there.
 */
export function sectionIn(
  sessions: ReadonlyArray<SessionInfo>,
  groups: ReadonlyArray<Group>,
): (id: SessionId) => GroupId | null | undefined {
  const known = new Set(groups.map((group) => group.id));
  const byId = new Map(sessions.map((session) => [session.id, session]));
  return (id) => {
    const session = byId.get(id);
    if (session === undefined) {
      return undefined;
    }
    return session.groupId !== null && known.has(session.groupId) ? session.groupId : null;
  };
}

/**
 * Sessions in the order the sidebar lists them: ungrouped first, then group by
 * group, oldest first. The sessions of a split are listed together, so their
 * rows can be drawn joined.
 */
export function orderedSessions(
  sessions: Array<SessionInfo>,
  groups: Array<Group>,
  splits: ReadonlyArray<Split>,
): Array<SessionInfo> {
  const byAge = [...sessions].sort((a, b) => a.createdAt - b.createdAt);
  const byId = new Map(byAge.map((session) => [session.id, session]));
  const known = new Set(groups.map((group) => group.id));
  const sections = [
    byAge.filter((session) => session.groupId === null || !known.has(session.groupId)),
    ...groups.map((group) => byAge.filter((session) => session.groupId === group.id)),
  ];
  return sections.flatMap((section) =>
    listedUnits(
      section.map((session) => session.id),
      splits,
    )
      .flat()
      .flatMap((id) => byId.get(id) ?? []),
  );
}

export const useAppStore = create<Store>((set, get) => ({
  sessions: [],
  groups: [],
  unsaved: { groups: false, settings: false },
  home: '',
  // Until the main process says what they are.
  settings: {
    resumeAgents: true,
    tellWhenNeeded: true,
    tellWhenFinished: true,
    sidebarWidth: SIDEBAR.usual,
    askFocus: true,
    untouchedAfter: UNTOUCHED_AFTER_DEFAULT,
    terminalFontSize: FONT_SIZE.usual,
  },
  settingsUnanswered: 0,
  focus: { current: null, categories: [], withoutSince: Date.now(), version: -1 },
  focusLog: [],
  focusSnoozedUntil: 0,
  view: 'terminal',
  selectedId: null,
  splits: [],
  splitDrag: null,
  paneRoom: null,
  seenAt: {},
  statuses: {},
  dialog: null,
  renamingId: null,
  sidebarOpen: true,
  sidebarDrag: null,
  pointedLink: null,
  now: Date.now(),
  pendingId: null,
  pendingWay: null,
  pinned: [],
  drag: { sessionId: null, over: null },

  applyState: (state) => {
    const {
      selectedId,
      splits,
      statuses,
      pendingId,
      pendingWay,
      pinned,
      focus,
      focusSnoozedUntil,
      settings,
      settingsUnanswered,
    } = get();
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
    const ordered = orderedSessions(state.sessions, state.groups, splits);
    const alive = new Set(ordered.map((session) => session.id));
    // A session that has ended leaves its split, and you are in a pane that is left.
    const ended = withoutEnded({ selectedId, splits }, alive);
    // A split whose sessions are no longer in the same group ends: it lives in one place.
    const left = {
      selectedId: ended.selectedId,
      splits: inOneSection(ended.splits, sectionIn(state.sessions, state.groups)),
    };
    const arrived = pendingId !== null && alive.has(pendingId);
    const shown = !arrived
      ? left
      : pendingWay === null
        ? choose(left, pendingId)
        : openNextTo(left, pendingId, pendingWay);
    set({
      pendingId: arrived ? null : pendingId,
      pendingWay: arrived ? null : pendingWay,
      sessions: state.sessions,
      groups: state.groups,
      unsaved: state.unsaved,
      home: state.home,
      settings: settingsUnanswered > 0 ? settings : state.settings,
      focus: state.focus,
      focusSnoozedUntil: started ? 0 : focusSnoozedUntil,
      statuses: nextStatuses,
      selectedId: shown.selectedId ?? ordered.at(-1)?.id ?? null,
      splits: shown.splits,
    });
  },

  select: (id) => {
    const { sessions, selectedId, splits } = get();
    const exists = id === null || sessions.some((session) => session.id === id);
    // Going to a session is going to its terminal, whatever was over it.
    set(
      exists
        ? {
            ...choose({ selectedId, splits }, id),
            pendingId: null,
            pendingWay: null,
            view: 'terminal',
          }
        : { pendingId: id, pendingWay: null, view: 'terminal' },
    );
  },

  openNextTo: (id, way) => {
    const { sessions, selectedId, splits } = get();
    const exists = sessions.some((session) => session.id === id);
    set(
      exists
        ? {
            ...openNextTo({ selectedId, splits }, id, way),
            pendingId: null,
            pendingWay: null,
            view: 'terminal',
          }
        : { pendingId: id, pendingWay: way, view: 'terminal' },
    );
  },

  putHere: (id) => {
    const { selectedId, splits } = get();
    set({
      ...putHere({ selectedId, splits }, id),
      pendingId: null,
      pendingWay: null,
      view: 'terminal',
    });
  },

  toggleAlone: () => {
    const { selectedId, splits } = get();
    set(toggleAlone({ selectedId, splits }));
  },

  takeOut: (id) => {
    const { selectedId, splits } = get();
    set(takenOut({ selectedId, splits }, id));
  },

  goToward: (to) => {
    const { selectedId, splits, seenAt } = get();
    set({ ...goToward({ selectedId, splits }, to, seenAt), view: 'terminal' });
  },

  setSplitShares: (side, shares) => {
    const { selectedId, splits } = get();
    // It ends a drag of the line, as setting the sidebar's width ends a drag of its edge.
    set({ ...withShares({ selectedId, splits }, side, shares), splitDrag: null });
  },

  setSplitDrag: (splitDrag) => set({ splitDrag }),

  setPaneRoom: (paneRoom) => set({ paneRoom }),

  restoreSplits: (splits) => {
    const { sessions, groups } = get();
    const alive = new Set(sessions.map((session) => session.id));
    set({ splits: inOneSection(restoredSplits(splits, alive), sectionIn(sessions, groups)) });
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
