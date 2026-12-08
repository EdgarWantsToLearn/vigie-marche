import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openHistoryDatabase(folder) {
  mkdirSync(folder, { recursive: true });
  const database = new DatabaseSync(join(folder, 'vigie.sqlite'));
  database.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  if (!database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vigie_feed_snapshots'").get()) {
    database.exec('BEGIN IMMEDIATE');
    try {
      for (const migration of ['0000_history.sql', '0001_feed_snapshots.sql']) {
        database.exec(readFileSync(new URL('./drizzle/' + migration, import.meta.url), 'utf8'));
      }
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
  for (const migration of ['0002_email_alerts.sql', '0003_beta_metrics.sql']) {
    database.exec(readFileSync(new URL('./drizzle/' + migration, import.meta.url), 'utf8'));
  }
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        bind(...args) {
          return {
            run: () => ({ meta: statement.run(...args) }),
            first: () => statement.get(...args),
            all: () => ({ results: statement.all(...args) }),
          };
        },
      };
    },
    batch(statements) {
      database.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement => statement.run());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => database.close(),
  };
}
