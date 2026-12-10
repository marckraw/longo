import { asc } from 'drizzle-orm';
import { groupNameKey } from '@shared/groups.ts';
import type { Group } from '@shared/types.ts';
import type { Database } from './client.ts';
import { groups } from './schema.ts';

export async function loadGroups(db: Database): Promise<Array<Group>> {
  const rows = await db.select().from(groups).orderBy(asc(groups.position));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    collapsed: row.collapsed,
    position: row.position,
  }));
}

/**
 * Replaces what is saved with exactly this list, all or nothing. There are only
 * ever a handful of groups, so writing them all is simpler and safer than
 * tracking which one changed.
 */
export async function saveGroups(db: Database, list: ReadonlyArray<Group>): Promise<void> {
  const now = new Date();
  const rows = list.map((group) => ({
    ...group,
    nameKey: groupNameKey(group.name),
    createdAt: now,
  }));
  const [first, ...rest] = rows;
  if (first === undefined) {
    await db.delete(groups);
    return;
  }
  await db.batch([db.delete(groups), db.insert(groups).values([first, ...rest])]);
}
