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
  /** When you last typed in it or something in it last worked, in ms */
  touchedAt: integer('touched_at').notNull().default(0),
  /** The conversation the session's Claude Code held when it was last seen, to resume it by */
  conversation: text('conversation'),
  /** What the session had in the foreground when it was last seen, as it would be typed */
  running: text('running'),
  /** What the session's terminal showed when it was last saved, as text a terminal can replay */
  screen: text('screen'),
  /** The size of the terminal `screen` was taken from, so it can be replayed at that size */
  screenCols: integer('screen_cols'),
  screenRows: integer('screen_rows'),
  /** When `screen` was saved, in ms */
  screenSavedAt: integer('screen_saved_at'),
});

/** The categories a focus can be filed under. */
export const focusCategories = sqliteTable('focus_categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** The name lower-cased and trimmed, so two categories cannot differ only by capitals */
  nameKey: text('name_key').notNull().unique(),
  /** One of the six category colours, by name */
  colour: text('colour').notNull(),
  position: integer('position').notNull(),
});

/**
 * Every focus: the one that is running, and all that have ended. This is the
 * focus log.
 */
export const focuses = sqliteTable('focuses', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Its tags, as a JSON list of words */
  tags: text('tags').notNull(),
  /**
   * Its category. Not tied to the categories table: a deleted category leaves
   * its id here, so putting the category back puts its focuses back in it.
   */
  categoryId: text('category_id'),
  /** The sessions it was linked to, as a JSON list of their ids, names and groups */
  links: text('links').notNull(),
  /** In ms */
  startedAt: integer('started_at').notNull(),
  /** The length chosen, with any minutes added since */
  minutes: integer('minutes').notNull(),
  /** In ms, or null while it runs */
  endedAt: integer('ended_at'),
  /** In ms: where counting stopped because the app was away when its time ran out */
  frozenAt: integer('frozen_at'),
});
