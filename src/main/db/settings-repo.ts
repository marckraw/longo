// The app's settings, kept as words in the settings table so that a setting
// added later needs no change to the database.

import { eq } from 'drizzle-orm';
import type { Settings } from '@shared/ipc.ts';
import type { Database } from './client.ts';
import { settings } from './schema.ts';

/** What every setting is until you change it. */
export const DEFAULT_SETTINGS: Settings = { resumeAgents: true };

const RESUME_AGENTS = 'resume-agents';

export async function loadSettings(db: Database): Promise<Settings> {
  const [resume] = await db.select().from(settings).where(eq(settings.key, RESUME_AGENTS));
  return {
    resumeAgents: resume === undefined ? DEFAULT_SETTINGS.resumeAgents : resume.value !== 'off',
  };
}

export async function saveSettings(db: Database, next: Settings): Promise<void> {
  const value = next.resumeAgents ? 'on' : 'off';
  await db
    .insert(settings)
    .values({ key: RESUME_AGENTS, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
