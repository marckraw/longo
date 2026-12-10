// The app's settings, kept as words in the settings table so that a setting
// added later needs no change to the database.

import type { Settings } from '@shared/ipc.ts';
import { fitSidebarWidth, SIDEBAR } from '@shared/sidebar.ts';
import type { Database } from './client.ts';
import { settings } from './schema.ts';

/** What every setting is until you change it. */
export const DEFAULT_SETTINGS: Settings = { resumeAgents: true, sidebarWidth: SIDEBAR.usual };

const RESUME_AGENTS = 'resume-agents';
const SIDEBAR_WIDTH = 'sidebar-width';

export async function loadSettings(db: Database): Promise<Settings> {
  const rows = await db.select().from(settings);
  const kept = new Map(rows.map((row) => [row.key, row.value]));
  const resume = kept.get(RESUME_AGENTS);
  const width = kept.get(SIDEBAR_WIDTH);
  return {
    resumeAgents: resume === undefined ? DEFAULT_SETTINGS.resumeAgents : resume !== 'off',
    // Whatever was written, the sidebar gets a width it can have.
    sidebarWidth:
      width === undefined ? DEFAULT_SETTINGS.sidebarWidth : fitSidebarWidth(Number(width)),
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
    keep(SIDEBAR_WIDTH, String(next.sidebarWidth)),
  ]);
}
