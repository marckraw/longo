// What is kept of each open session, so it can be brought back after a restart:
// where it was, what it was called, and what its terminal showed.

import { asc, eq } from 'drizzle-orm';
import type { SessionScreen } from '@shared/ipc.ts';
import { splitsSchema } from '@shared/schemas.ts';
import type { RestorableSession } from '@shared/session-restore.ts';
import type { Split } from '@shared/split.ts';
import type { SessionId } from '@shared/types.ts';
import type { Database } from './client.ts';
import { sessions, settings } from './schema.ts';

/** The part of a session that outlives the app. Its shell does not. */
export type SessionRecord = RestorableSession;

export interface SavedSession extends SessionRecord {
  /** What its terminal showed when it was last saved, or null if that was never saved */
  screen: string | null;
  screenCols: number | null;
  screenRows: number | null;
  screenSavedAt: number | null;
}

const SELECTED_SESSION = 'selected-session';
const SPLITS = 'splits';

/** The saved sessions, oldest first: the order the sidebar lists them in. */
export async function loadSavedSessions(db: Database): Promise<Array<SavedSession>> {
  return db.select().from(sessions).orderBy(asc(sessions.createdAt));
}

/** Writes a session's details, new or changed. What is saved of its screen is left alone. */
export async function saveSession(db: Database, record: SessionRecord): Promise<void> {
  const { id, groupId, givenName, cwd, createdAt, touchedAt, conversation, running } = record;
  const kept = { groupId, givenName, cwd, createdAt, touchedAt, conversation, running };
  await db
    .insert(sessions)
    .values({ id, ...kept })
    .onConflictDoUpdate({ target: sessions.id, set: kept });
}

export async function deleteSavedSession(db: Database, id: SessionId): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, id));
}

/** Saves what some sessions' terminals show. A screen for a session that is not saved is dropped. */
export async function saveScreens(
  db: Database,
  screens: ReadonlyArray<SessionScreen>,
  savedAt: number,
): Promise<void> {
  const [first, ...rest] = screens.map(({ id, screen, cols, rows }) =>
    db
      .update(sessions)
      .set({ screen, screenCols: cols, screenRows: rows, screenSavedAt: savedAt })
      .where(eq(sessions.id, id)),
  );
  if (first !== undefined) {
    await db.batch([first, ...rest]);
  }
}

/** The session that was on screen when the app last ran, or null. */
export async function loadSelectedSession(db: Database): Promise<SessionId | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, SELECTED_SESSION));
  return row === undefined || row.value === '' ? null : row.value;
}

export async function saveSelectedSession(db: Database, id: SessionId | null): Promise<void> {
  const value = id ?? '';
  await db
    .insert(settings)
    .values({ key: SELECTED_SESSION, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** The pairs of sessions there were when the app last ran. What cannot be read counts as none. */
export async function loadSplits(db: Database): Promise<Array<Split>> {
  const [row] = await db.select().from(settings).where(eq(settings.key, SPLITS));
  if (row === undefined || row.value === '') {
    return [];
  }
  try {
    const read = splitsSchema.safeParse(JSON.parse(row.value));
    return read.success ? read.data : [];
  } catch {
    return [];
  }
}

export async function saveSplits(db: Database, splits: ReadonlyArray<Split>): Promise<void> {
  const value = JSON.stringify(splits);
  await db
    .insert(settings)
    .values({ key: SPLITS, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
