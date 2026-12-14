// The focus log and its categories on disk. A focus is written one row at a
// time, because the log only grows; the categories are a handful and are
// written whole, as the groups are.

import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { CATEGORY_COLOURS } from '@shared/focus.ts';
import type { Focus, FocusCategory } from '@shared/focus.ts';
import { groupNameKey } from '@shared/groups.ts';
import { focusLinkSchema } from '@shared/schemas.ts';
import type { Database } from './client.ts';
import { focusCategories, focuses, settings } from './schema.ts';

const tagsSchema = z.array(z.string());
const linksSchema = z.array(focusLinkSchema);
const colourSchema = z.enum(CATEGORY_COLOURS);

/** A list kept as JSON, or an empty list if what is there cannot be read. */
function listFrom<Item>(schema: z.ZodType<Array<Item>>, kept: string): Array<Item> {
  try {
    const parsed = schema.safeParse(JSON.parse(kept));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** Every focus, oldest first. */
export async function loadFocuses(db: Database): Promise<Array<Focus>> {
  const rows = await db.select().from(focuses).orderBy(asc(focuses.startedAt));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    tags: listFrom(tagsSchema, row.tags),
    categoryId: row.categoryId,
    links: listFrom(linksSchema, row.links),
    startedAt: row.startedAt,
    minutes: row.minutes,
    endedAt: row.endedAt,
    frozenAt: row.frozenAt,
  }));
}

/** Writes a focus, new or changed. */
export async function saveFocus(db: Database, focus: Focus): Promise<void> {
  const { id, name, categoryId, startedAt, minutes, endedAt, frozenAt } = focus;
  const kept = {
    name,
    tags: JSON.stringify(focus.tags),
    categoryId,
    links: JSON.stringify(focus.links),
    startedAt,
    minutes,
    endedAt,
    frozenAt,
  };
  await db
    .insert(focuses)
    .values({ id, ...kept })
    .onConflictDoUpdate({ target: focuses.id, set: kept });
}

export async function deleteFocus(db: Database, id: string): Promise<void> {
  await db.delete(focuses).where(eq(focuses.id, id));
}

export async function loadCategories(db: Database): Promise<Array<FocusCategory>> {
  const rows = await db.select().from(focusCategories).orderBy(asc(focusCategories.position));
  return rows.map((row) => {
    const colour = colourSchema.safeParse(row.colour);
    return {
      id: row.id,
      name: row.name,
      // A colour this version does not know is shown as the last, plainest one.
      colour: colour.success ? colour.data : 'slate',
      position: row.position,
    };
  });
}

/** Replaces the saved categories with exactly this list, all or nothing. */
export async function saveCategories(
  db: Database,
  list: ReadonlyArray<FocusCategory>,
): Promise<void> {
  const rows = list.map((category) => ({ ...category, nameKey: groupNameKey(category.name) }));
  const [first, ...rest] = rows;
  if (first === undefined) {
    await db.delete(focusCategories);
    return;
  }
  await db.batch([db.delete(focusCategories), db.insert(focusCategories).values([first, ...rest])]);
}

const FOCUS_SEEN_AT = 'focus-seen-at';

/** When the app's clock last ticked, in ms, or null. A gap since then means the app was away. */
export async function loadFocusSeenAt(db: Database): Promise<number | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, FOCUS_SEEN_AT));
  const seen = Number(row?.value);
  return row === undefined || !Number.isFinite(seen) ? null : seen;
}

export async function saveFocusSeenAt(db: Database, at: number): Promise<void> {
  const value = String(at);
  await db
    .insert(settings)
    .values({ key: FOCUS_SEEN_AT, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
