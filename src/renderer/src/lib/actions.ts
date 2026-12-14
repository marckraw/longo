// Things the window does to sessions and groups. Components call these, so the
// wording of a message or the order of two steps lives in one place.

import { toast } from 'sonner';
import type { Settings } from '@shared/ipc.ts';
import { hasLeftSomethingRunning } from '@shared/session-state.ts';
import { fitSidebarWidth } from '@shared/sidebar.ts';
import { partnerOf, splitOf } from '@shared/split.ts';
import type { SplitWay } from '@shared/split.ts';
import type { Group, GroupId, SessionId } from '@shared/types.ts';
import { sectionIn, useAppStore } from '@/store/app-store.ts';
import { currentPaneSize } from '@/terminal/terminal-registry.ts';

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
 * Starts a session in a second pane, to the right of the one you are in or
 * under it, in the same folder and the same group, and pairs the two. A
 * session that already has a pair keeps it: a split has two panes.
 */
export async function splitNew(way: SplitWay): Promise<void> {
  const { selectedId, sessions, splits, openNextTo } = useAppStore.getState();
  const here = sessions.find((session) => session.id === selectedId);
  if (!here) {
    await newSession(null);
    return;
  }
  if (splitOf(splits, here.id) !== null) {
    toast('A split has two panes. Unpair these two to split again.');
    return;
  }
  const session = await window.api.sessions.create(here.groupId, currentPaneSize(), here.id);
  openNextTo(session.id, way);
}

/** How Jump or a row's menu takes you to a session: just there, into the pane you are in, or into the pane next to it. */
export type JumpHow = 'go' | 'here' | SplitWay;

/**
 * Goes to a session, and its pair comes with it. If it is in a collapsed
 * group, the group opens so its row can be seen. `how` can instead put the
 * session into the pair on screen: in the pane you are in, or the one next to it.
 */
export async function jumpTo(id: SessionId, how: JumpHow = 'go'): Promise<void> {
  const state = useAppStore.getState();
  const session = state.sessions.find((candidate) => candidate.id === id);
  if (!session) {
    return;
  }
  if (how === 'go') {
    state.select(id);
  } else {
    // A pair lives in one group: a session that joins one comes to where it is, first.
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
  const group = state.groups.find((candidate) => candidate.id === session.groupId);
  if (group?.collapsed === true) {
    await window.api.groups.setCollapsed(group.id, false);
  }
}

export async function closeSession(id: SessionId): Promise<void> {
  await window.api.sessions.close(id);
}

/**
 * Closes a session the way you ask for it: at once, unless its agent is in the
 * middle of something: working, waiting for your answer, or with a command
 * still running after its turn. Then it asks first.
 */
export async function askToCloseSession(id: SessionId): Promise<void> {
  const state = useAppStore.getState();
  const status = state.statuses[id];
  // A turn that failed can still have left a command running behind it.
  const midTurn =
    status?.agent === true &&
    (status.state === 'working' ||
      status.state === 'needs-you' ||
      status.state === 'background' ||
      hasLeftSomethingRunning(status));
  if (midTurn) {
    state.openDialog({ kind: 'close-session', sessionId: id });
    return;
  }
  await closeSession(id);
}

/** Moves a session to a group, or to none. The session it is paired with goes with it. */
export async function moveSession(id: SessionId, groupId: GroupId | null): Promise<void> {
  const partner = partnerOf(useAppStore.getState().splits, id);
  await window.api.sessions.moveMany(partner === null ? [id] : [id, partner], groupId);
}

export async function renameSession(id: SessionId, name: string | null): Promise<void> {
  await window.api.sessions.rename(id, name);
}

export async function changeSettings(settings: Settings): Promise<void> {
  await window.api.settings.set(settings);
}

/** Gives the sidebar a width, at once, and keeps it for next time. It ends a drag of its edge. */
export async function setSidebarWidth(width: number): Promise<void> {
  const settings = { ...useAppStore.getState().settings, sidebarWidth: fitSidebarWidth(width) };
  // The window does not wait for the main process to agree: the edge must not jump back.
  useAppStore.setState({ settings, sidebarDrag: null });
  await window.api.settings.set(settings);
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
