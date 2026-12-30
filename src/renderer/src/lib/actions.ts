// Things the window does to sessions and groups. Components call these, so the
// wording of a message or the order of two steps lives in one place.

import { toast } from 'sonner';
import type { Settings } from '@shared/ipc.ts';
import { closeWarning } from '@shared/closing.ts';
import { changeFontSize } from '@shared/font-size.ts';
import type { FontSizeChange } from '@shared/font-size.ts';
import { initialStatus } from '@shared/session-state.ts';
import { fitSidebarWidth } from '@shared/sidebar.ts';
import { hasRoomNextTo, membersOf, splitOf } from '@shared/split.ts';
import type { SplitWay } from '@shared/split.ts';
import type { Group, GroupId, SessionId } from '@shared/types.ts';
import { sectionIn, useAppStore } from '@/store/app-store.ts';
import { cellSize, currentPaneSize, showTextInTerminal } from '@/terminal/terminal-registry.ts';

/** Starts a session, in the folder of the one you are in. */
export async function newSession(groupId: GroupId | null): Promise<void> {
  const { selectedId, select } = useAppStore.getState();
  const session = await window.api.sessions.create(groupId, currentPaneSize(), selectedId);
  select(session.id);
}

/** Starts a session and gives it a name, as Jump does when nothing matches what was typed. */
export async function startNamedSession(name: string): Promise<void> {
  const { selectedId, select } = useAppStore.getState();
  const session = await window.api.sessions.create(null, currentPaneSize(), selectedId);
  select(session.id);
  await window.api.sessions.rename(session.id, name);
}

/**
 * True when a session can be opened in a new pane next to the one you are in.
 * Where the panes on screen would no longer all fit, it says so and is false:
 * a new pane never makes the others disappear.
 */
function roomNextTo(id: SessionId, way: SplitWay): boolean {
  const { selectedId, splits, paneRoom } = useAppStore.getState();
  if (paneRoom === null || hasRoomNextTo({ selectedId, splits }, id, way, paneRoom, cellSize())) {
    return true;
  }
  toast(
    way === 'beside'
      ? 'There is no room for another pane beside this one.'
      : 'There is no room for another pane under this one.',
  );
  return false;
}

/**
 * Starts a session in a new pane, to the right of the one you are in or under
 * it, in the same folder and the same group, and shows the two together. In a
 * split it is one more pane, while there is room.
 */
export async function splitNew(way: SplitWay): Promise<void> {
  const { selectedId, sessions, openNextTo } = useAppStore.getState();
  const here = sessions.find((session) => session.id === selectedId);
  if (!here) {
    await newSession(null);
    return;
  }
  // No session has this id: it stands for the one that is about to be started.
  if (!roomNextTo('', way)) {
    return;
  }
  const session = await window.api.sessions.create(here.groupId, currentPaneSize(), here.id);
  openNextTo(session.id, way);
}

/** How Jump or a row's menu takes you to a session: just there, into the pane you are in, or into a new pane next to it. */
export type JumpHow = 'go' | 'here' | SplitWay;

/**
 * Goes to a session, and its split comes with it. If it is in a collapsed
 * group, the group opens so its row can be seen. `how` can instead put the
 * session into the split on screen: in the pane you are in, or in a new one
 * next to it. With `said`, it also goes to where the terminal says that.
 */
export async function jumpTo(
  id: SessionId,
  how: JumpHow = 'go',
  said: string | null = null,
): Promise<void> {
  const state = useAppStore.getState();
  const session = state.sessions.find((candidate) => candidate.id === id);
  if (!session) {
    return;
  }
  if (how === 'go') {
    state.select(id);
  } else if (how !== 'here' && !roomNextTo(id, how)) {
    return;
  } else {
    // A split lives in one group: a session that joins one comes to where it is, first.
    const sectionOf = sectionIn(state.sessions, state.groups);
    const mine = state.selectedId === null ? undefined : sectionOf(state.selectedId);
    const joins = how !== 'here' || splitOf(state.splits, state.selectedId) !== null;
    if (joins && mine !== undefined && sectionOf(id) !== mine) {
      await window.api.sessions.move(id, mine);
    }
    if (how === 'here') {
      state.putHere(id);
    } else {
      state.openNextTo(id, how);
    }
  }
  if (said !== null) {
    showTextInTerminal(id, said);
  }
  const group = state.groups.find((candidate) => candidate.id === session.groupId);
  if (group?.collapsed === true) {
    await window.api.groups.setCollapsed(group.id, false);
  }
}

export async function closeSession(id: SessionId): Promise<void> {
  await window.api.sessions.close(id);
}

/**
 * Closes a session the way you ask for it: at once, unless that would cut
 * something off: its agent in the middle of a turn, or a command that is still
 * running. Then it asks first.
 */
export async function askToCloseSession(id: SessionId): Promise<void> {
  const { statuses, sessions, home, openDialog } = useAppStore.getState();
  const status = statuses[id] ?? initialStatus(0);
  const cwd = sessions.find((session) => session.id === id)?.cwd ?? home;
  // An agent's status says what it is doing. What a shell runs is looked up now,
  // so a server you have just stopped is not asked about.
  const program = status.agent ? null : await window.api.sessions.running(id);
  const warning = closeWarning(status, { program, cwd, home });
  if (warning === null) {
    await closeSession(id);
    return;
  }
  openDialog({ kind: 'close-session', sessionId: id, warning });
}

/** Moves a session to a group, or to none. The sessions it is shown with go with it. */
export async function moveSession(id: SessionId, groupId: GroupId | null): Promise<void> {
  await window.api.sessions.moveMany(membersOf(useAppStore.getState().splits, id), groupId);
}

export async function renameSession(id: SessionId, name: string | null): Promise<void> {
  await window.api.sessions.rename(id, name);
}

/**
 * Takes in settings the window has chosen, at once, and keeps them. The window
 * does not wait for the main process to agree, and what it says meanwhile is
 * older, so it is not taken in: a step must not be undone by the one before it.
 */
async function keepSettings(settings: Settings, more: { sidebarDrag?: null } = {}): Promise<void> {
  useAppStore.setState((state) => ({
    ...more,
    settings,
    settingsUnanswered: state.settingsUnanswered + 1,
  }));
  try {
    await window.api.settings.set(settings);
  } finally {
    useAppStore.setState((state) => ({ settingsUnanswered: state.settingsUnanswered - 1 }));
  }
}

export async function changeSettings(settings: Settings): Promise<void> {
  await keepSettings(settings);
}

/** Gives the sidebar a width, at once, and keeps it for next time. It ends a drag of its edge. */
export async function setSidebarWidth(width: number): Promise<void> {
  const settings = { ...useAppStore.getState().settings, sidebarWidth: fitSidebarWidth(width) };
  // The edge must not jump back.
  await keepSettings(settings, { sidebarDrag: null });
}

/**
 * Makes every terminal's text a point bigger or smaller, or its usual size, at
 * once. Each press counts, however quickly they come: each steps from the last.
 */
export async function setFontSize(change: FontSizeChange): Promise<void> {
  const { settings } = useAppStore.getState();
  const terminalFontSize = changeFontSize(settings.terminalFontSize, change);
  if (terminalFontSize !== settings.terminalFontSize) {
    await keepSettings({ ...settings, terminalFontSize });
  }
}

export async function setGroupCollapsed(group: Group, collapsed: boolean): Promise<void> {
  await window.api.groups.setCollapsed(group.id, collapsed);
}

function deletedMessage(name: string, sessionCount: number): string {
  if (sessionCount === 0) {
    return `${name} deleted.`;
  }
  if (sessionCount === 1) {
    return `${name} deleted. Its session has no group now.`;
  }
  return `${name} deleted. Its ${sessionCount} sessions have no group now.`;
}

/**
 * Deletes a group without asking, because nothing is lost: its sessions carry
 * on with no group, and Undo puts the group and its sessions back.
 */
export async function deleteGroup(group: Group): Promise<void> {
  const deleted = await window.api.groups.remove(group.id);
  toast(deletedMessage(group.name, deleted.sessionIds.length), {
    duration: 8000,
    action: {
      label: 'Undo',
      onClick: () => {
        void window.api.groups.restore(deleted);
      },
    },
  });
}
