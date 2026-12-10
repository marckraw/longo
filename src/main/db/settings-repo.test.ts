import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './client.ts';
import type { OpenDatabase } from './client.ts';
import { settings } from './schema.ts';
import { saveSelectedSession } from './sessions-repo.ts';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings-repo.ts';

const migrations = resolve(import.meta.dirname, '../../../drizzle');

describe('settings in the database', () => {
  let open: OpenDatabase;

  beforeEach(async () => {
    open = await openDatabase(':memory:', migrations);
  });

  afterEach(() => {
    open.close();
  });

  it('resumes agents until you say otherwise', async () => {
    expect(DEFAULT_SETTINGS.resumeAgents).toBe(true);
    expect(await loadSettings(open.db)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps a setting switched off, and switched back on', async () => {
    await saveSettings(open.db, { ...DEFAULT_SETTINGS, resumeAgents: false });
    expect(await loadSettings(open.db)).toEqual({ ...DEFAULT_SETTINGS, resumeAgents: false });
    await saveSettings(open.db, { ...DEFAULT_SETTINGS, resumeAgents: true });
    expect(await loadSettings(open.db)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps the width you gave the sidebar', async () => {
    expect(DEFAULT_SETTINGS.sidebarWidth).toBe(304);
    await saveSettings(open.db, { ...DEFAULT_SETTINGS, sidebarWidth: 412 });
    expect(await loadSettings(open.db)).toEqual({ ...DEFAULT_SETTINGS, sidebarWidth: 412 });
  });

  it('gives the sidebar a width it can have, whatever was written down', async () => {
    await open.db.insert(settings).values({ key: 'sidebar-width', value: '9000' });
    expect((await loadSettings(open.db)).sidebarWidth).toBe(480);
    await open.db.update(settings).set({ value: 'wide' });
    expect((await loadSettings(open.db)).sidebarWidth).toBe(304);
  });

  it('is not disturbed by the other things the app remembers', async () => {
    await saveSettings(open.db, { resumeAgents: false, sidebarWidth: 260 });
    await saveSelectedSession(open.db, 'a');
    expect(await loadSettings(open.db)).toEqual({ resumeAgents: false, sidebarWidth: 260 });
  });
});
