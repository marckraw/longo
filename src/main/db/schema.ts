import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** The name lower-cased and trimmed, so two groups cannot differ only by capitals */
  nameKey: text('name_key').notNull().unique(),
  position: integer('position').notNull(),
  collapsed: integer('collapsed', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

/** Key and value pairs for app settings, and for small things the app remembers between runs. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/**
 * The sessions that are open, so they can be brought back when the app next
 * starts. A row is written when a session starts and removed when it ends.
 */
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  /**
   * The group the session is in. Not tied to the groups table: groups are saved
   * on their own, and a group that has gone is ignored when sessions come back.
   */
  groupId: text('group_id'),
  givenName: text('given_name'),
  /** The session's current folder when it was last seen */
  cwd: text('cwd').notNull(),
  /** In ms. It is what orders the sidebar, so it is kept exactly. */
  createdAt: integer('created_at').notNull(),
  /** The conversation the session's agent held when it was last seen, to resume it by */
  conversation: text('conversation'),
  /** What the session's terminal showed when it was last saved, as text a terminal can replay */
  screen: text('screen'),
  /** The size of the terminal `screen` was taken from, so it can be replayed at that size */
  screenCols: integer('screen_cols'),
  screenRows: integer('screen_rows'),
  /** When `screen` was saved, in ms */
  screenSavedAt: integer('screen_saved_at'),
});
