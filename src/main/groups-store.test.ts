import { describe, expect, it } from 'vitest';
import type { Group } from '@shared/types.ts';
import { createGroupsStore } from './groups-store.ts';

function setup(initial: Array<Group> = []) {
  const saved: Array<Array<Group>> = [];
  let failing = false;
  const errors: Array<unknown> = [];
  const store = createGroupsStore(
    initial,
    async (groups) => {
      if (failing) {
        throw new Error('disk full');
      }
      saved.push([...groups]);
    },
    (error) => errors.push(error),
  );
  return { store, saved, errors, fail: (value: boolean) => (failing = value) };
}

describe('groups store', () => {
  it('creates groups at the end and saves after each change', async () => {
    const { store, saved } = setup();
    const first = await store.create('  Second brain ');
    const second = await store.create('Backpack');
    expect(first.ok && first.group?.name).toBe('Second brain');
    expect(store.list().map((group) => [group.name, group.position])).toEqual([
      ['Second brain', 0],
      ['Backpack', 1],
    ]);
    expect(second.ok).toBe(true);
    expect(saved).toHaveLength(2);
  });

  it('refuses an empty or taken name without changing anything', async () => {
    const { store, saved } = setup();
    await store.create('Backpack');
    expect(await store.create('  ')).toEqual({ ok: false, problem: { kind: 'empty' } });
    expect(await store.create('BACKPACK')).toEqual({
      ok: false,
      problem: { kind: 'taken', by: 'Backpack' },
    });
    expect(store.list()).toHaveLength(1);
    expect(saved).toHaveLength(1);
  });

  it('renames a group, and lets it keep its own name', async () => {
    const { store } = setup();
    const made = await store.create('Backpack');
    const id = made.ok && made.group ? made.group.id : '';
    expect((await store.rename(id, 'backpack')).ok).toBe(true);
    expect(store.list()[0]?.name).toBe('backpack');
  });

  it('removes a group and can put it back in its place', async () => {
    const { store } = setup();
    const first = await store.create('Second brain');
    await store.create('Backpack');
    const id = first.ok && first.group ? first.group.id : '';
    const removed = await store.remove(id);
    expect(store.list().map((group) => group.name)).toEqual(['Backpack']);
    expect(removed && (await store.restore(removed))).toBe(true);
    expect(store.list().map((group) => group.name)).toEqual(['Second brain', 'Backpack']);
  });

  it('will not restore a group whose name was taken in the meantime', async () => {
    const { store } = setup();
    const made = await store.create('Backpack');
    const removed = await store.remove(made.ok && made.group ? made.group.id : '');
    await store.create('backpack');
    expect(removed && (await store.restore(removed))).toBe(false);
  });

  it('keeps the change in memory when saving fails, and saves it on retry', async () => {
    const { store, saved, errors, fail } = setup();
    fail(true);
    await store.create('Backpack');
    expect(store.list()).toHaveLength(1);
    expect(store.saveFailed()).toBe(true);
    expect(errors).toHaveLength(1);

    fail(false);
    await store.retrySave();
    expect(store.saveFailed()).toBe(false);
    expect(saved.at(-1)?.map((group) => group.name)).toEqual(['Backpack']);
  });
});
