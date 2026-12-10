// Things the window does to sessions and groups. Components call these, so the
// wording of a message or the order of two steps lives in one place.

import { toast } from 'sonner';
import type { Settings } from '@shared/ipc.ts';
import type { Group, GroupId, SessionId } from '@shared/types.ts';
import { useAppStore } from '@/store/app-store.ts';
import { currentPaneSize } from '@/terminal/terminal-registry.ts';

export async function newSession(groupId: GroupId | null): Promise<void> {
  const session = await window.api.sessions.create(groupId, currentPaneSize());
  useAppStore.getState().select(session.id);
}

export async function closeSession(id: SessionId): Promise<void> {
  await window.api.sessions.close(id);
}

export async function moveSession(id: SessionId, groupId: GroupId | null): Promise<void> {
  await window.api.sessions.move(id, groupId);
}

export async function renameSession(id: SessionId, name: string | null): Promise<void> {
  await window.api.sessions.rename(id, name);
}

export async function changeSettings(settings: Settings): Promise<void> {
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
