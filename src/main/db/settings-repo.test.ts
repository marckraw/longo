import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './client.ts';
import type { OpenDatabase } from './client.ts';
import { settings } from './schema.ts';
import { saveSelectedSession } from './sessions-repo.ts';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  loadWindowBounds,
  saveSettings,
  saveWindowBounds,
} from './settings-repo.ts';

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

  it('keeps the size you gave the terminal', async () => {
    expect(DEFAULT_SETTINGS.terminalFontSize).toBe(13);
    await saveSettings(open.db, { ...DEFAULT_SETTINGS, terminalFontSize: 17 });
    expect(await loadSettings(open.db)).toEqual({ ...DEFAULT_SETTINGS, terminalFontSize: 17 });
  });

  it('gives the terminal a size it can have, whatever was written down', async () => {
    await open.db.insert(settings).values({ key: 'terminal-font-size', value: '72' });
    expect((await loadSettings(open.db)).terminalFontSize).toBe(24);
    await open.db.update(settings).set({ value: '3' });
    expect((await loadSettings(open.db)).terminalFontSize).toBe(9);
    await open.db.update(settings).set({ value: 'large' });
    expect((await loadSettings(open.db)).terminalFontSize).toBe(13);
  });

  it('is not disturbed by the other things the app remembers', async () => {
    const chosen = {
      resumeAgents: false,
      tellWhenNeeded: false,
      tellWhenFinished: false,
      sidebarWidth: 260,
      askFocus: false,
      untouchedAfter: 'week' as const,
      terminalFontSize: 11,
    };
    await saveSettings(open.db, chosen);
    await saveSelectedSession(open.db, 'a');
    await saveWindowBounds(open.db, { x: 1, y: 2, width: 900, height: 600 });
    expect(await loadSettings(open.db)).toEqual(chosen);
  });

  it('tells you when an agent needs you until you say not to', async () => {
    expect(DEFAULT_SETTINGS.tellWhenNeeded).toBe(true);
    await saveSettings(open.db, { ...DEFAULT_SETTINGS, tellWhenNeeded: false });
    expect((await loadSettings(open.db)).tellWhenNeeded).toBe(false);
  });

  it('tells you when an agent finishes until you say not to, and apart from when it needs you', async () => {
    expect(DEFAULT_SETTINGS.tellWhenFinished).toBe(true);
    await saveSettings(open.db, { ...DEFAULT_SETTINGS, tellWhenFinished: false });
    expect(await loadSettings(open.db)).toMatchObject({
      tellWhenFinished: false,
      tellWhenNeeded: true,
    });
  });

  it('keeps where the window was, and makes nothing of what it cannot read', async () => {
    expect(await loadWindowBounds(open.db)).toBeNull();
    await saveWindowBounds(open.db, { x: 120, y: 80, width: 1500, height: 950 });
    expect(await loadWindowBounds(open.db)).toEqual({ x: 120, y: 80, width: 1500, height: 950 });
    await open.db.update(settings).set({ value: '{"x": "left"}' });
    expect(await loadWindowBounds(open.db)).toBeNull();
    await open.db.update(settings).set({ value: 'not json' });
    expect(await loadWindowBounds(open.db)).toBeNull();
  });
});
