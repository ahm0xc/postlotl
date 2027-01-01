import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import type { Db } from ".";

export type SqliteMigration = { name: string; sql: string };

const migrationFiles = import.meta.glob<string>("../../../drizzle/*/migration.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const sqliteMigrations: SqliteMigration[] = Object.entries(migrationFiles)
  .map(([path, sql]) => ({ name: path.split("/").at(-2)!, sql }))
  .toSorted((a, b) => a.name.localeCompare(b.name));

const listAppliedMigrations = (db: Db): Set<string> => {
  const table = db.$client
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();

  if (!table) {
    return new Set();
  }

  const rows = db.$client
    .prepare<[], { name: string | null }>("SELECT name FROM __drizzle_migrations")
    .all();

  return new Set(rows.flatMap((row) => (row.name ? [row.name] : [])));
};

export const applySqliteMigrations = (
  db: Db,
  migrations: SqliteMigration[] = sqliteMigrations,
): string[] => {
  const alreadyApplied = listAppliedMigrations(db);
  const pending = migrations
    .map((migration) => migration.name)
    .filter((name) => !alreadyApplied.has(name));

  if (pending.length === 0) {
    return [];
  }

  const migrationsFolder = mkdtempSync(join(tmpdir(), "postlotl-migrations-"));

  try {
    for (const migration of migrations) {
      mkdirSync(join(migrationsFolder, migration.name));
      writeFileSync(join(migrationsFolder, migration.name, "migration.sql"), migration.sql);
    }

    migrate(db, { migrationsFolder });
  } finally {
    rmSync(migrationsFolder, { recursive: true, force: true });
  }

  return pending;
};
