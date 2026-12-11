// The app was called "Terminal app" until version 0.2.0, and kept its data
// under that name. This brings that data along the first time the app starts
// under its new name, so the rename costs nobody their sessions.

import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export interface AdoptedData {
  /** True if the old data folder was taken over as the new one */
  folder: boolean;
  /** True if the old database inside it was given its new name */
  database: boolean;
}

/** The files SQLite keeps for one database: the file itself and its two companions. */
const DATABASE_PARTS = ['', '-wal', '-shm'];

/**
 * Takes over the data kept under the app's old name. A folder that already
 * exists under the new name is left alone: it is never merged with the old one.
 * `appData` is the folder that holds every app's data.
 */
export function adoptOldData(
  appData: string,
  was: { folder: string; database: string },
  now: { folder: string; database: string },
): AdoptedData {
  const oldFolder = join(appData, was.folder);
  const newFolder = join(appData, now.folder);
  const adopted: AdoptedData = { folder: false, database: false };

  if (!existsSync(newFolder) && existsSync(oldFolder)) {
    renameSync(oldFolder, newFolder);
    adopted.folder = true;
  }

  const oldDatabase = join(newFolder, was.database);
  const newDatabase = join(newFolder, now.database);
  if (existsSync(oldDatabase) && !existsSync(newDatabase)) {
    // All three move together, or SQLite would not find what it had not yet written into the file.
    for (const part of DATABASE_PARTS) {
      if (existsSync(`${oldDatabase}${part}`)) {
        renameSync(`${oldDatabase}${part}`, `${newDatabase}${part}`);
      }
    }
    adopted.database = true;
  }
  return adopted;
}
