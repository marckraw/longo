import { describe, expect, it } from 'vitest';
import type { Focus, FocusCategory, FocusInput } from '@shared/focus.ts';
import { createFocusStore } from './focus-store.ts';

const MIN = 60_000;
const START = new Date(2026, 11, 10, 9, 0).getTime();

function input(changed: Partial<FocusInput> = {}): FocusInput {
  return { name: 'Fix preset sync', minutes: 45, categoryId: null, links: [], ...changed };
}

function setup(focuses: Array<Focus> = [], categories: Array<FocusCategory> = []) {
  const saved: Array<Focus> = [];
  const forgotten: Array<string> = [];
  const savedCategories: Array<Array<FocusCategory>> = [];
  const errors: Array<string> = [];
  let failing = false;
  const store = createFocusStore({
    focuses,
    categories,
    keep: {
      focus: async (focus) => {
        if (failing) {
          throw new Error('disk full');
        }
        saved.push(focus);
      },
      forget: async (id) => {
        forgotten.push(id);
      },
      categories: async (list) => {
        savedCategories.push([...list]);
      },
    },
    onError: (what) => errors.push(what),
    startedAt: START,
  });
  return {
    store,
    saved,
    forgotten,
    savedCategories,
    errors,
    fail: (value: boolean) => (failing = value),
  };
}

const work: FocusCategory = { id: 'w', name: 'EF work', colour: 'violet', position: 0 };

function ended(id: string, startedAt: number, minutes: number): Focus {
  return {
    id,
    name: `Focus ${id}`,
    tags: [],
    categoryId: null,
    links: [],
    startedAt,
    minutes,
    endedAt: startedAt + minutes * MIN,
    frozenAt: null,
  };
}

describe('starting a focus', () => {
  it('starts one with its name, tags, length and links, and saves it', async () => {
    const { store, saved } = setup([], [work]);
    const links = [{ sessionId: 's1', name: 'zsh', group: null }];
    const result = await store.start(
      input({ name: 'Review the PR #review', minutes: 25, categoryId: 'w', links }),
      START,
    );
    expect(result).toEqual({ ok: true });
    expect(store.state().current).toMatchObject({
      name: 'Review the PR',
      tags: ['review'],
      categoryId: 'w',
      links,
      startedAt: START,
      minutes: 25,
      endedAt: null,
    });
    expect(saved).toHaveLength(1);
  });

  it('refuses a focus with no name', async () => {
    const { store } = setup();
    expect(await store.start(input({ name: ' #review ' }), START)).toEqual({
      ok: false,
      problem: 'empty',
    });
    expect(store.state().current).toBeNull();
  });

  it('does not file a focus under a category that is not there', async () => {
    const { store } = setup();
    await store.start(input({ categoryId: 'gone' }), START);
    expect(store.state().current?.categoryId).toBeNull();
  });

  it('ends the one that was running, with the time it really had', async () => {
    const { store } = setup();
    await store.start(input(), START);
    await store.start(input({ name: 'Release' }), START + 20 * MIN);
    expect(store.log().map((focus) => [focus.name, focus.endedAt])).toEqual([
      ['Fix preset sync', START + 20 * MIN],
    ]);
    expect(store.state().current?.name).toBe('Release');
  });

  it('counts a little time past its end for the one that was running, but not a lot', async () => {
    const little = setup();
    await little.store.start(input(), START);
    await little.store.start(input({ name: 'Release' }), START + 48 * MIN);
    expect(little.store.log()[0]?.endedAt).toBe(START + 48 * MIN);

    const lot = setup();
    await lot.store.start(input(), START);
    await lot.store.start(input({ name: 'Release' }), START + 165 * MIN);
    expect(lot.store.log()[0]?.endedAt).toBe(START + 45 * MIN);
  });

  it('keeps the focus in memory when it cannot be saved, and says so', async () => {
    const { store, errors, fail } = setup();
    fail(true);
    await store.start(input(), START);
    expect(store.state().current?.name).toBe('Fix preset sync');
    expect(errors).toEqual(['Could not save a focus that started']);
  });
});

describe('ending a focus', () => {
  it('ends before its time at the moment it is finished', async () => {
    const { store } = setup();
    await store.start(input(), START);
    await store.finish({ countOver: true, links: [] }, START + 30 * MIN);
    expect(store.state().current).toBeNull();
    expect(store.log()[0]?.endedAt).toBe(START + 30 * MIN);
  });

  it('counts the time past its end, or does not, as asked', async () => {
    const counted = setup();
    await counted.store.start(input(), START);
    await counted.store.finish({ countOver: true, links: [] }, START + 60 * MIN);
    expect(counted.store.log()[0]?.endedAt).toBe(START + 60 * MIN);

    const dropped = setup();
    await dropped.store.start(input(), START);
    await dropped.store.finish({ countOver: false, links: [] }, START + 60 * MIN);
    expect(dropped.store.log()[0]?.endedAt).toBe(START + 45 * MIN);
  });

  it('counts the time without a focus from when the last one ended', async () => {
    const { store } = setup();
    expect(store.state().withoutSince).toBe(START);
    await store.start(input(), START + MIN);
    await store.finish({ countOver: false, links: [] }, START + 70 * MIN);
    expect(store.state().withoutSince).toBe(START + 46 * MIN);
  });

  it('does not count time without a focus from before the app started', () => {
    const { store } = setup([ended('old', START - 600 * MIN, 45)]);
    expect(store.state().withoutSince).toBe(START);
  });

  it('keeps the names its sessions had when it ended', async () => {
    const { store } = setup();
    await store.start(input({ links: [{ sessionId: 's1', name: 'zsh', group: null }] }), START);
    const links = [{ sessionId: 's1', name: 'Fix preset sync', group: 'Backpack' }];
    await store.finish({ countOver: true, links }, START + 10 * MIN);
    expect(store.log()[0]?.links).toEqual(links);
  });

  it('adds ten minutes while it runs, and not once its time is up', async () => {
    const { store } = setup();
    await store.start(input(), START);
    await store.addMinutes(START + 40 * MIN);
    expect(store.state().current?.minutes).toBe(55);
    await store.addMinutes(START + 56 * MIN);
    expect(store.state().current?.minutes).toBe(55);
  });

  it('says the log changed whenever it did', async () => {
    const { store } = setup();
    const before = store.state().version;
    await store.start(input(), START);
    const started = store.state().version;
    await store.finish({ countOver: true, links: [] }, START + MIN);
    expect(started).toBeGreaterThan(before);
    expect(store.state().version).toBeGreaterThan(started);
  });
});

describe('what was kept from before', () => {
  it('carries on with the focus that was running', () => {
    const running = { ...ended('a', START - 10 * MIN, 45), endedAt: null };
    const { store } = setup([running, ended('b', START - 200 * MIN, 25)]);
    expect(store.state().current?.id).toBe('a');
    expect(store.log().map((focus) => focus.id)).toEqual(['b']);
  });

  it('runs only the newest if more than one was left running', () => {
    const older = { ...ended('a', START - 100 * MIN, 45), endedAt: null };
    const newer = { ...ended('b', START - 10 * MIN, 45), endedAt: null };
    const { store, saved } = setup([older, newer]);
    expect(store.state().current?.id).toBe('b');
    expect(store.log()).toEqual([{ ...older, endedAt: older.startedAt + 45 * MIN }]);
    expect(saved.map((focus) => focus.id)).toEqual(['a']);
  });
});

describe('the notification that the time is up', () => {
  it('is due once, when the time runs out', async () => {
    const { store } = setup();
    await store.start(input(), START);
    expect(store.takeEndNotice(START + 44 * MIN)).toBeNull();
    expect(store.takeEndNotice(START + 45 * MIN)?.name).toBe('Fix preset sync');
    expect(store.takeEndNotice(START + 50 * MIN)).toBeNull();
  });

  it('is due again after minutes were added', async () => {
    const { store } = setup();
    await store.start(input(), START);
    await store.addMinutes(START + 40 * MIN);
    expect(store.takeEndNotice(START + 50 * MIN)).toBeNull();
    expect(store.takeEndNotice(START + 55 * MIN)).not.toBeNull();
  });

  it('is not due for a focus whose time ran out before the app started', () => {
    const running = { ...ended('a', START - 100 * MIN, 45), endedAt: null };
    const { store } = setup([running]);
    expect(store.takeEndNotice(START + MIN)).toBeNull();
  });
});

describe('the app having been away', () => {
  it('stops the count where the app left off, and saves that', async () => {
    const { store, saved } = setup();
    await store.start(input(), START);
    await store.away(START + 50 * MIN, START + 900 * MIN);
    expect(store.state().current?.frozenAt).toBe(START + 50 * MIN);
    expect(saved.at(-1)?.frozenAt).toBe(START + 50 * MIN);
    await store.finish({ countOver: true, links: [] }, START + 900 * MIN);
    expect(store.log()[0]?.endedAt).toBe(START + 50 * MIN);
  });

  it('changes nothing when the app is back within the focus', async () => {
    const { store, saved } = setup();
    await store.start(input(), START);
    await store.away(START + 5 * MIN, START + 20 * MIN);
    expect(store.state().current?.frozenAt).toBeNull();
    expect(saved).toHaveLength(1);
  });
});

describe('changing the log', () => {
  it('changes the running focus, its links included', async () => {
    const { store } = setup([], [work]);
    await store.start(input(), START);
    const id = store.state().current?.id ?? '';
    const links = [{ sessionId: 's2', name: 'npm start', group: null }];
    await store.edit(id, { name: 'Fix the sync #backpack', categoryId: 'w', links });
    expect(store.state().current).toMatchObject({
      name: 'Fix the sync',
      tags: ['backpack'],
      categoryId: 'w',
      links,
    });
  });

  it('changes a focus in the log, and leaves its links alone when given none', async () => {
    const kept = {
      ...ended('a', START - 100 * MIN, 45),
      links: [{ sessionId: 's1', name: 'zsh', group: null }],
    };
    const { store } = setup([kept]);
    await store.edit('a', { name: 'Renamed', categoryId: null, links: null });
    expect(store.log()[0]).toMatchObject({ name: 'Renamed', links: kept.links });
    expect(await store.edit('a', { name: '  ', categoryId: null, links: null })).toEqual({
      ok: false,
      problem: 'empty',
    });
  });

  it('deletes a focus and puts it back', async () => {
    const { store, forgotten } = setup([ended('a', START - 100 * MIN, 45)]);
    const removed = await store.remove('a');
    expect(store.log()).toEqual([]);
    expect(forgotten).toEqual(['a']);
    expect(await store.remove('a')).toBeNull();
    if (removed) {
      await store.restore(removed);
      await store.restore(removed);
    }
    expect(store.log().map((focus) => focus.id)).toEqual(['a']);
  });
});

describe('categories', () => {
  it('creates them in order and saves the list', async () => {
    const { store, savedCategories } = setup();
    const first = await store.createCategory({ name: ' EF work ', colour: 'violet' });
    await store.createCategory({ name: 'longo.', colour: 'teal' });
    expect(first.ok && first.category.name).toBe('EF work');
    expect(store.state().categories.map((c) => [c.name, c.colour, c.position])).toEqual([
      ['EF work', 'violet', 0],
      ['longo.', 'teal', 1],
    ]);
    expect(savedCategories).toHaveLength(2);
  });

  it('refuses a name that is empty or taken', async () => {
    const { store } = setup([], [work]);
    expect(await store.createCategory({ name: 'ef work', colour: 'teal' })).toEqual({
      ok: false,
      problem: { kind: 'taken', by: 'EF work' },
    });
    expect(await store.updateCategory('w', { name: '', colour: 'teal' })).toEqual({
      ok: false,
      problem: { kind: 'empty' },
    });
  });

  it('renames and recolours one in place', async () => {
    const { store } = setup([], [work]);
    await store.updateCategory('w', { name: 'Work', colour: 'slate' });
    expect(store.state().categories).toEqual([{ ...work, name: 'Work', colour: 'slate' }]);
  });

  it('deletes one without touching its focuses, and puts it back', async () => {
    const filed = { ...ended('a', START - 100 * MIN, 45), categoryId: 'w' };
    const { store, saved } = setup([filed], [work]);
    const removed = await store.removeCategory('w');
    expect(store.state().categories).toEqual([]);
    expect(store.log()[0]?.categoryId).toBe('w');
    expect(saved).toEqual([]);
    expect(removed && (await store.restoreCategory(removed))).toBe(true);
    expect(store.state().categories).toEqual([work]);
  });

  it('does not put one back once its name has been taken', async () => {
    const { store } = setup([], [work]);
    const removed = await store.removeCategory('w');
    await store.createCategory({ name: 'EF Work', colour: 'pink' });
    expect(removed && (await store.restoreCategory(removed))).toBe(false);
  });
});
