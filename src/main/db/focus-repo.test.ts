import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Focus, FocusCategory } from '@shared/focus.ts';
import { openDatabase } from './client.ts';
import type { OpenDatabase } from './client.ts';
import {
  deleteFocus,
  loadCategories,
  loadFocuses,
  loadFocusSeenAt,
  saveCategories,
  saveFocus,
  saveFocusSeenAt,
} from './focus-repo.ts';
import { loadGroups, saveGroups } from './groups-repo.ts';
import { focuses } from './schema.ts';
import { loadSettings, DEFAULT_SETTINGS } from './settings-repo.ts';

const migrations = resolve(import.meta.dirname, '../../../drizzle');

const review: Focus = {
  id: 'a',
  name: 'Review hero blok PR',
  tags: ['review'],
  categoryId: 'w',
  links: [{ sessionId: 's1', name: 'Dependabot triage', group: 'Backpack' }],
  startedAt: 2000,
  minutes: 45,
  endedAt: null,
  frozenAt: null,
};
const earlier: Focus = { ...review, id: 'b', name: 'Earlier', startedAt: 1000, endedAt: 1500 };

const work: FocusCategory = { id: 'w', name: 'EF work', colour: 'violet', position: 0 };
const own: FocusCategory = { id: 'l', name: 'longo.', colour: 'teal', position: 1 };

describe('the focus log in the database', () => {
  let open: OpenDatabase;

  beforeEach(async () => {
    open = await openDatabase(':memory:', migrations);
  });

  afterEach(() => {
    open.close();
  });

  it('starts empty', async () => {
    expect(await loadFocuses(open.db)).toEqual([]);
    expect(await loadCategories(open.db)).toEqual([]);
    expect(await loadFocusSeenAt(open.db)).toBeNull();
  });

  it('saves focuses and loads them back oldest first, tags and links included', async () => {
    await saveFocus(open.db, review);
    await saveFocus(open.db, earlier);
    expect(await loadFocuses(open.db)).toEqual([earlier, review]);
  });

  it('writes a change over what was there', async () => {
    await saveFocus(open.db, review);
    const done = { ...review, minutes: 55, endedAt: 9000, frozenAt: 8000 };
    await saveFocus(open.db, done);
    expect(await loadFocuses(open.db)).toEqual([done]);
  });

  it('deletes one focus', async () => {
    await saveFocus(open.db, review);
    await saveFocus(open.db, earlier);
    await deleteFocus(open.db, 'a');
    expect(await loadFocuses(open.db)).toEqual([earlier]);
  });

  it('reads tags and links it cannot make sense of as none', async () => {
    await open.db.insert(focuses).values({
      id: 'x',
      name: 'Odd',
      tags: 'not json',
      categoryId: null,
      links: '[{"name":3}]',
      startedAt: 1,
      minutes: 15,
    });
    expect(await loadFocuses(open.db)).toMatchObject([{ id: 'x', tags: [], links: [] }]);
  });

  it('saves the categories whole and loads them back in order', async () => {
    await saveCategories(open.db, [own, work]);
    expect(await loadCategories(open.db)).toEqual([work, own]);
    await saveCategories(open.db, [{ ...own, name: 'longo', position: 0 }]);
    expect(await loadCategories(open.db)).toEqual([{ ...own, name: 'longo', position: 0 }]);
    await saveCategories(open.db, []);
    expect(await loadCategories(open.db)).toEqual([]);
  });

  it('keeps the old categories when the new ones cannot be saved', async () => {
    await saveCategories(open.db, [work]);
    const clash: FocusCategory = { id: 'c', name: 'ef WORK', colour: 'pink', position: 1 };
    await expect(saveCategories(open.db, [work, clash])).rejects.toThrow();
    expect(await loadCategories(open.db)).toEqual([work]);
  });

  it('remembers when the app was last seen running, apart from the settings', async () => {
    await saveFocusSeenAt(open.db, 1234);
    await saveFocusSeenAt(open.db, 5678);
    expect(await loadFocusSeenAt(open.db)).toBe(5678);
    expect(await loadSettings(open.db)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('a database from before there was focus', () => {
  const journalSchema = z.looseObject({ entries: z.array(z.unknown()) });

  it('gains the focus tables and keeps what it had', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'longo-migrations-'));
    try {
      // The migrations as they were before focus: the first two only.
      const older = join(folder, 'drizzle');
      cpSync(migrations, older, { recursive: true });
      const journalFile = join(older, 'meta', '_journal.json');
      const journal = journalSchema.parse(JSON.parse(readFileSync(journalFile, 'utf8')));
      writeFileSync(
        journalFile,
        JSON.stringify({ ...journal, entries: journal.entries.slice(0, 2) }),
      );

      const file = join(folder, 'longo.db');
      const brain = { id: 'g', name: 'Second brain', collapsed: false, position: 0 };
      const before = await openDatabase(file, older);
      await saveGroups(before.db, [brain]);
      await expect(loadFocuses(before.db)).rejects.toThrow();
      before.close();

      const after = await openDatabase(file, migrations);
      expect(await loadGroups(after.db)).toEqual([brain]);
      expect(await loadFocuses(after.db)).toEqual([]);
      await saveFocus(after.db, review);
      await saveCategories(after.db, [work]);
      expect(await loadFocuses(after.db)).toEqual([review]);
      expect(await loadCategories(after.db)).toEqual([work]);
      after.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
