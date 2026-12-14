// SQLite through Drizzle, using the SQLite that is built into Node (and so into
// Electron). That keeps the database free of native modules to compile.

import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import type { SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { migrate } from 'drizzle-orm/sqlite-proxy/migrator';
import { focusCategories, focuses, groups, sessions, settings } from './schema.ts';

const schema = { focusCategories, focuses, groups, sessions, settings };

export type Database = SqliteRemoteDatabase<typeof schema>;

export interface OpenDatabase {
  db: Database;
  close: () => void;
}

/** Drizzle hands over its parameters untyped; SQLite takes only these kinds of value. */
function sqlValue(value: unknown): SQLInputValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint'
  ) {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  throw new TypeError(`SQLite cannot store a value of type ${typeof value}`);
}

/** Opens (or creates) the database file and brings it up to the latest migration. */
export async function openDatabase(file: string, migrationsFolder: string): Promise<OpenDatabase> {
  const sqlite = new DatabaseSync(file);
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const transaction = (work: () => void): void => {
    sqlite.exec('BEGIN');
    try {
      work();
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  };

  const execute = (sql: string, params: Array<unknown>, method: string) => {
    const statement = sqlite.prepare(sql);
    const values = params.map(sqlValue);
    if (method === 'run') {
      statement.run(...values);
      return { rows: [] };
    }
    // Drizzle reads each row as a list of column values, in the order it selected them.
    const rows = statement.all(...values).map((row) => Object.values(row));
    // It wants one row for "get" and a list of rows for everything else.
    return { rows: method === 'get' ? (rows[0] ?? []) : rows };
  };

  const db = drizzle(
    async (sql, params: Array<unknown>, method) => execute(sql, params, method),
    // A batch is all or nothing: every statement runs inside one transaction.
    async (queries) => {
      const results: Array<ReturnType<typeof execute>> = [];
      transaction(() => {
        for (const query of queries) {
          const params: Array<unknown> = query.params;
          results.push(execute(query.sql, params, query.method));
        }
      });
      return results;
    },
    { schema },
  );

  await migrate(
    db,
    async (queries) => {
      transaction(() => {
        for (const query of queries) {
          sqlite.exec(query);
        }
      });
    },
    { migrationsFolder },
  );

  return { db, close: () => sqlite.close() };
}
