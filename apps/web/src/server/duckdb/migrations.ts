import type { DuckDBConnection } from "@duckdb/node-api";

export type DuckDbMigration = { name: string; sql: string };

const migrationFiles = import.meta.glob<string>("../../../duckdb/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const duckDbMigrations: DuckDbMigration[] = Object.entries(migrationFiles)
  .map(([path, sql]) => ({ name: path.slice(path.lastIndexOf("/") + 1, -".sql".length), sql }))
  .toSorted((a, b) => a.name.localeCompare(b.name));

export const applyDuckDbMigrations = async (
  connection: DuckDBConnection,
  migrations: DuckDbMigration[] = duckDbMigrations,
): Promise<string[]> => {
  await connection.run(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT current_timestamp
    )
  `);

  const reader = await connection.runAndReadAll("SELECT name FROM schema_migrations");
  const applied = new Set(reader.getColumnsJS()[0] as string[] | undefined);
  const newlyApplied: string[] = [];

  for (const migration of migrations) {
    if (applied.has(migration.name)) {
      continue;
    }

    await connection.run("BEGIN TRANSACTION");

    try {
      await connection.run(migration.sql);
      await connection.run("INSERT INTO schema_migrations (name) VALUES ($name)", {
        name: migration.name,
      });
      await connection.run("COMMIT");
    } catch (error) {
      await connection.run("ROLLBACK");
      throw new Error(`DuckDB migration ${migration.name} failed`, { cause: error });
    }

    newlyApplied.push(migration.name);
  }

  return newlyApplied;
};
