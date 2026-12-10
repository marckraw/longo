import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Group } from '@shared/types.ts';
import { openDatabase } from './client.ts';
import type { OpenDatabase } from './client.ts';
import { loadGroups, saveGroups } from './groups-repo.ts';

const migrations = resolve(import.meta.dirname, '../../../drizzle');

const brain: Group = { id: 'a', name: 'Second brain', collapsed: false, position: 0 };
const backpack: Group = { id: 'b', name: 'Backpack', collapsed: true, position: 1 };

describe('groups in the database', () => {
  let open: OpenDatabase;

  beforeEach(async () => {
    open = await openDatabase(':memory:', migrations);
  });

  afterEach(() => {
    open.close();
  });

  it('starts empty', async () => {
    expect(await loadGroups(open.db)).toEqual([]);
  });

  it('saves a list and loads it back in order', async () => {
    await saveGroups(open.db, [backpack, brain]);
    expect(await loadGroups(open.db)).toEqual([brain, backpack]);
  });

  it('replaces what was saved, including down to nothing', async () => {
    await saveGroups(open.db, [brain, backpack]);
    await saveGroups(open.db, [{ ...backpack, name: 'Backpack apps', position: 0 }]);
    expect(await loadGroups(open.db)).toEqual([
      { ...backpack, name: 'Backpack apps', position: 0 },
    ]);
    await saveGroups(open.db, []);
    expect(await loadGroups(open.db)).toEqual([]);
  });

  it('keeps the old list when the new one cannot be saved', async () => {
    await saveGroups(open.db, [brain]);
    const clash: Group = { id: 'c', name: 'second BRAIN', collapsed: false, position: 2 };
    await expect(saveGroups(open.db, [brain, clash])).rejects.toThrow();
    expect(await loadGroups(open.db)).toEqual([brain]);
  });
});
