import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './client.ts';
import type { OpenDatabase } from './client.ts';
import { settings } from './schema.ts';
import {
  deleteSavedSession,
  loadSavedSessions,
  loadSelectedSession,
  loadSplits,
  saveScreens,
  saveSelectedSession,
  saveSplits,
  saveSession,
} from './sessions-repo.ts';
import type { SessionRecord } from './sessions-repo.ts';
import { pairOf } from '@shared/split.ts';
import type { Split } from '@shared/split.ts';

const migrations = resolve(import.meta.dirname, '../../../drizzle');

const graph: SessionRecord = {
  id: 'a',
  groupId: 'brain',
  givenName: 'Graph view',
  cwd: '/Users/me/Projects/ef-brain',
  createdAt: 1_796_930_000_000,
  touchedAt: 1_796_930_600_000,
  conversation: '50cd4769-7121-4094-afe0-1ef04f3a6f40',
  running: 'claude',
};
const shell: SessionRecord = {
  id: 'b',
  groupId: null,
  givenName: null,
  cwd: '/Users/me',
  createdAt: 1_796_930_000_500,
  touchedAt: 1_796_930_000_500,
  conversation: null,
  running: null,
};
const unsaved = { screen: null, screenCols: null, screenRows: null, screenSavedAt: null };

describe('sessions in the database', () => {
  let open: OpenDatabase;

  beforeEach(async () => {
    open = await openDatabase(':memory:', migrations);
  });

  afterEach(() => {
    open.close();
  });

  it('starts empty', async () => {
    expect(await loadSavedSessions(open.db)).toEqual([]);
    expect(await loadSelectedSession(open.db)).toBeNull();
  });

  it('saves sessions and loads them back oldest first', async () => {
    await saveSession(open.db, shell);
    await saveSession(open.db, graph);
    expect(await loadSavedSessions(open.db)).toEqual([
      { ...graph, ...unsaved },
      { ...shell, ...unsaved },
    ]);
  });

  it('keeps only what a session record holds', async () => {
    await saveSession(open.db, { ...shell, shellName: 'zsh', foreground: 'vim' } as SessionRecord);
    expect(await loadSavedSessions(open.db)).toEqual([{ ...shell, ...unsaved }]);
  });

  it('saves a change to a session without losing its screen', async () => {
    await saveSession(open.db, graph);
    await saveScreens(open.db, [{ id: 'a', screen: 'npm test\r\n', cols: 120, rows: 40 }], 42);
    await saveSession(open.db, {
      ...graph,
      groupId: null,
      givenName: null,
      cwd: '/tmp',
      conversation: null,
    });
    expect(await loadSavedSessions(open.db)).toEqual([
      {
        ...graph,
        groupId: null,
        givenName: null,
        cwd: '/tmp',
        conversation: null,
        screen: 'npm test\r\n',
        screenCols: 120,
        screenRows: 40,
        screenSavedAt: 42,
      },
    ]);
  });

  it('saves several screens at once, and replaces one saved before', async () => {
    await saveSession(open.db, graph);
    await saveSession(open.db, shell);
    await saveScreens(open.db, [{ id: 'a', screen: 'old', cols: 80, rows: 24 }], 1);
    await saveScreens(
      open.db,
      [
        { id: 'a', screen: 'new', cols: 100, rows: 30 },
        { id: 'b', screen: 'ls', cols: 90, rows: 20 },
      ],
      2,
    );
    const saved = await loadSavedSessions(open.db);
    expect(
      saved.map((session) => [
        session.id,
        session.screen,
        session.screenCols,
        session.screenRows,
        session.screenSavedAt,
      ]),
    ).toEqual([
      ['a', 'new', 100, 30, 2],
      ['b', 'ls', 90, 20, 2],
    ]);
  });

  it('drops a screen for a session that is not saved', async () => {
    await saveScreens(open.db, [{ id: 'gone', screen: 'ls', cols: 80, rows: 24 }], 1);
    await saveScreens(open.db, [], 1);
    expect(await loadSavedSessions(open.db)).toEqual([]);
  });

  it('forgets a session that has ended', async () => {
    await saveSession(open.db, graph);
    await saveSession(open.db, shell);
    await deleteSavedSession(open.db, 'a');
    expect((await loadSavedSessions(open.db)).map((session) => session.id)).toEqual(['b']);
  });

  it('remembers which session was on screen, or that none was', async () => {
    await saveSelectedSession(open.db, 'a');
    expect(await loadSelectedSession(open.db)).toBe('a');
    await saveSelectedSession(open.db, 'b');
    expect(await loadSelectedSession(open.db)).toBe('b');
    await saveSelectedSession(open.db, null);
    expect(await loadSelectedSession(open.db)).toBeNull();
  });

  it('remembers which sessions are shown together, or that none are', async () => {
    expect(await loadSplits(open.db)).toEqual([]);
    const splits: Array<Split> = [
      { ...pairOf('a', 'b', 'below'), alone: true },
      {
        way: 'beside',
        alone: false,
        sides: [
          { share: 0.6, panes: [{ id: 'c', share: 1 }] },
          {
            share: 0.4,
            panes: [
              { id: 'd', share: 0.5 },
              { id: 'e', share: 0.25 },
              { id: 'f', share: 0.25 },
            ],
          },
        ],
      },
    ];
    await saveSplits(open.db, splits);
    expect(await loadSplits(open.db)).toEqual(splits);
    await saveSplits(open.db, []);
    expect(await loadSplits(open.db)).toEqual([]);
  });

  it('reads a pair kept by 0.8.1 or before as a split of two', async () => {
    await open.db.insert(settings).values({
      key: 'splits',
      value: '[{"first":"a","second":"b","way":"below","share":0.75,"alone":true}]',
    });
    expect(await loadSplits(open.db)).toEqual([
      {
        way: 'below',
        alone: true,
        sides: [
          { share: 0.75, panes: [{ id: 'a', share: 1 }] },
          { share: 0.25, panes: [{ id: 'b', share: 1 }] },
        ],
      },
    ]);
  });

  it('takes splits it cannot read for none', async () => {
    await open.db.insert(settings).values({ key: 'splits', value: '[{"first":"a"' });
    expect(await loadSplits(open.db)).toEqual([]);
    await open.db
      .update(settings)
      .set({ value: '[{"first":"a","second":"b","way":"across","share":0.5,"alone":false}]' })
      .where(eq(settings.key, 'splits'));
    expect(await loadSplits(open.db)).toEqual([]);
  });
});
