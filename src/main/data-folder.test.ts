import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { adoptOldData } from './data-folder.ts';

const was = { folder: 'terminal-app', database: 'terminal-app.db' };
const now = { folder: 'longo', database: 'longo.db' };

describe('adoptOldData', () => {
  let appData: string;

  beforeEach(() => {
    appData = mkdtempSync(join(tmpdir(), 'longo-data-'));
  });

  const write = (path: string, text: string): void => {
    mkdirSync(join(appData, path, '..'), { recursive: true });
    writeFileSync(join(appData, path), text);
  };
  const read = (path: string): string => readFileSync(join(appData, path), 'utf8');

  it('takes the old folder and its database over under the new name', () => {
    write('terminal-app/terminal-app.db', 'sessions');
    write('terminal-app/terminal-app.db-wal', 'not yet written in');
    write('terminal-app/Cookies', 'other things the app keeps');

    expect(adoptOldData(appData, was, now)).toEqual({ folder: true, database: true });
    expect(existsSync(join(appData, 'terminal-app'))).toBe(false);
    expect(read('longo/longo.db')).toBe('sessions');
    expect(read('longo/longo.db-wal')).toBe('not yet written in');
    expect(read('longo/Cookies')).toBe('other things the app keeps');
    expect(existsSync(join(appData, 'longo/terminal-app.db'))).toBe(false);
  });

  it('does nothing on a Mac that never had the app', () => {
    expect(adoptOldData(appData, was, now)).toEqual({ folder: false, database: false });
    expect(existsSync(join(appData, 'longo'))).toBe(false);
  });

  it('does nothing the second time', () => {
    write('terminal-app/terminal-app.db', 'sessions');
    adoptOldData(appData, was, now);
    expect(adoptOldData(appData, was, now)).toEqual({ folder: false, database: false });
    expect(read('longo/longo.db')).toBe('sessions');
  });

  it('never puts old data over data kept under the new name', () => {
    write('terminal-app/terminal-app.db', 'old sessions');
    write('longo/longo.db', 'new sessions');
    expect(adoptOldData(appData, was, now)).toEqual({ folder: false, database: false });
    expect(read('longo/longo.db')).toBe('new sessions');
    expect(read('terminal-app/terminal-app.db')).toBe('old sessions');
  });

  it('gives the database its new name in a folder that already has the new one', () => {
    write('longo/terminal-app.db', 'sessions');
    expect(adoptOldData(appData, was, now)).toEqual({ folder: false, database: true });
    expect(read('longo/longo.db')).toBe('sessions');
  });
});
