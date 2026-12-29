// The app's settings, kept as words in the settings table so that a setting
// added later needs no change to the database.

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { fitFontSize, FONT_SIZE } from '@shared/font-size.ts';
import type { Settings } from '@shared/ipc.ts';
import { fitSidebarWidth, SIDEBAR } from '@shared/sidebar.ts';
import { readUntouchedAfter, UNTOUCHED_AFTER_DEFAULT } from '@shared/untouched.ts';
import type { Bounds } from '@shared/window-bounds.ts';
import type { Database } from './client.ts';
import { settings } from './schema.ts';

/** What every setting is until you change it. */
export const DEFAULT_SETTINGS: Settings = {
  resumeAgents: true,
  tellWhenNeeded: true,
  tellWhenFinished: true,
  sidebarWidth: SIDEBAR.usual,
  askFocus: true,
  untouchedAfter: UNTOUCHED_AFTER_DEFAULT,
  terminalFontSize: FONT_SIZE.usual,
};

const RESUME_AGENTS = 'resume-agents';
const TELL_WHEN_NEEDED = 'tell-when-needed';
const TELL_WHEN_FINISHED = 'tell-when-finished';
const WINDOW_BOUNDS = 'window-bounds';
const SIDEBAR_WIDTH = 'sidebar-width';
const ASK_FOCUS = 'ask-focus';
const UNTOUCHED_AFTER = 'untouched-after';
const TERMINAL_FONT_SIZE = 'terminal-font-size';

export async function loadSettings(db: Database): Promise<Settings> {
  const rows = await db.select().from(settings);
  const kept = new Map(rows.map((row) => [row.key, row.value]));
  const resume = kept.get(RESUME_AGENTS);
  const tell = kept.get(TELL_WHEN_NEEDED);
  const tellFinished = kept.get(TELL_WHEN_FINISHED);
  const width = kept.get(SIDEBAR_WIDTH);
  const ask = kept.get(ASK_FOCUS);
  const fontSize = kept.get(TERMINAL_FONT_SIZE);
  return {
    resumeAgents: resume === undefined ? DEFAULT_SETTINGS.resumeAgents : resume !== 'off',
    tellWhenNeeded: tell === undefined ? DEFAULT_SETTINGS.tellWhenNeeded : tell !== 'off',
    tellWhenFinished:
      tellFinished === undefined ? DEFAULT_SETTINGS.tellWhenFinished : tellFinished !== 'off',
    // Whatever was written, the sidebar gets a width it can have.
    sidebarWidth:
      width === undefined ? DEFAULT_SETTINGS.sidebarWidth : fitSidebarWidth(Number(width)),
    askFocus: ask === undefined ? DEFAULT_SETTINGS.askFocus : ask !== 'off',
    untouchedAfter: readUntouchedAfter(kept.get(UNTOUCHED_AFTER)),
    // And the terminal a size it can have.
    terminalFontSize:
      fontSize === undefined ? DEFAULT_SETTINGS.terminalFontSize : fitFontSize(Number(fontSize)),
  };
}

export async function saveSettings(db: Database, next: Settings): Promise<void> {
  const keep = (key: string, value: string) =>
    db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  await db.batch([
    keep(RESUME_AGENTS, next.resumeAgents ? 'on' : 'off'),
    keep(TELL_WHEN_NEEDED, next.tellWhenNeeded ? 'on' : 'off'),
    keep(TELL_WHEN_FINISHED, next.tellWhenFinished ? 'on' : 'off'),
    keep(SIDEBAR_WIDTH, String(next.sidebarWidth)),
    keep(ASK_FOCUS, next.askFocus ? 'on' : 'off'),
    keep(UNTOUCHED_AFTER, next.untouchedAfter),
    keep(TERMINAL_FONT_SIZE, String(next.terminalFontSize)),
  ]);
}

const boundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

/** Where the window was and how large when it was last moved or resized, or null. */
export async function loadWindowBounds(db: Database): Promise<Bounds | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, WINDOW_BOUNDS));
  if (row === undefined) {
    return null;
  }
  try {
    const parsed = boundsSchema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveWindowBounds(db: Database, bounds: Bounds): Promise<void> {
  const { x, y, width, height } = bounds;
  const value = JSON.stringify({ x, y, width, height });
  await db
    .insert(settings)
    .values({ key: WINDOW_BOUNDS, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
