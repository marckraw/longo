// The groups, held in memory and written to disk after every change. Memory is
// what the app shows, so a failed write never loses what you see: the store
// remembers that the save failed and can try again.

import { randomUUID } from 'node:crypto';
import { checkGroupName } from '@shared/groups.ts';
import type { GroupNameCheck } from '@shared/groups.ts';
import type { Group, GroupId } from '@shared/types.ts';

export interface GroupsStore {
  list: () => Array<Group>;
  saveFailed: () => boolean;
  /** Adds a group at the end, if its name is allowed */
  create: (name: string) => Promise<GroupNameCheck & { group?: Group }>;
  rename: (id: GroupId, name: string) => Promise<GroupNameCheck>;
  setCollapsed: (id: GroupId, collapsed: boolean) => Promise<void>;
  /** Removes a group and returns it, or null if there is no such group */
  remove: (id: GroupId) => Promise<Group | null>;
  /** Puts a removed group back, unless its name has been taken since */
  restore: (group: Group) => Promise<boolean>;
  retrySave: () => Promise<void>;
}

export type SaveGroups = (groups: ReadonlyArray<Group>) => Promise<void>;

export function createGroupsStore(
  initial: ReadonlyArray<Group>,
  save: SaveGroups,
  onSaveError: (error: unknown) => void,
): GroupsStore {
  let groups = [...initial].sort((a, b) => a.position - b.position);
  let failed = false;

  const persist = async (): Promise<void> => {
    try {
      await save(groups);
      failed = false;
    } catch (error) {
      failed = true;
      onSaveError(error);
    }
  };

  return {
    list: () => groups,
    saveFailed: () => failed,

    create: async (name) => {
      const check = checkGroupName(name, groups, null);
      if (!check.ok) {
        return check;
      }
      const position = groups.reduce((highest, group) => Math.max(highest, group.position), -1) + 1;
      const group: Group = { id: randomUUID(), name: check.name, collapsed: false, position };
      groups = [...groups, group];
      await persist();
      return { ...check, group };
    },

    rename: async (id, name) => {
      const check = checkGroupName(name, groups, id);
      if (!check.ok) {
        return check;
      }
      const current = groups.find((group) => group.id === id);
      if (current && current.name !== check.name) {
        groups = groups.map((group) => (group.id === id ? { ...group, name: check.name } : group));
        await persist();
      }
      return check;
    },

    setCollapsed: async (id, collapsed) => {
      groups = groups.map((group) => (group.id === id ? { ...group, collapsed } : group));
      await persist();
    },

    remove: async (id) => {
      const removed = groups.find((group) => group.id === id) ?? null;
      if (!removed) {
        return null;
      }
      groups = groups.filter((group) => group.id !== id);
      await persist();
      return removed;
    },

    restore: async (group) => {
      if (groups.some((existing) => existing.id === group.id)) {
        return true;
      }
      if (!checkGroupName(group.name, groups, null).ok) {
        return false;
      }
      groups = [...groups, group].sort((a, b) => a.position - b.position);
      await persist();
      return true;
    },

    retrySave: persist,
  };
}
