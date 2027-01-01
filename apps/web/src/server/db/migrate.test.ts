import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applySqliteMigrations, sqliteMigrations } from "./migrate";
import { relations } from "./relations";

describe("applySqliteMigrations", () => {
  let sqlite: Database.Database;
  let db: ReturnType<typeof drizzle<typeof relations>>;

  const tables = () =>
    sqlite
      .prepare<[], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((row) => row.name);

  beforeEach(() => {
    sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    db = drizzle({ client: sqlite, relations });
  });

  afterEach(() => {
    sqlite.close();
  });

  it("embeds the drizzle migration folders", () => {
    expect(sqliteMigrations.length).toBeGreaterThan(0);
    expect(sqliteMigrations[0]!.name).toMatch(/^\d{14}_/);
  });

  it("creates the schema on an empty database and is a no-op afterwards", () => {
    expect(applySqliteMigrations(db)).toEqual(sqliteMigrations.map((migration) => migration.name));
    expect(tables()).toEqual(
      expect.arrayContaining(["__drizzle_migrations", "event_spool", "person", "person_visitor"]),
    );

    expect(applySqliteMigrations(db)).toEqual([]);
    expect(sqlite.prepare("SELECT count(*) AS count FROM __drizzle_migrations").get()).toEqual({
      count: sqliteMigrations.length,
    });
  });

  it("applies only new migrations and rolls back a failing one", () => {
    const first = { name: "20270101000000_create_a", sql: "CREATE TABLE a (id INTEGER)" };
    const broken = {
      name: "20270102000000_broken",
      sql: "CREATE TABLE b (id INTEGER);\n--> statement-breakpoint\nINSERT INTO missing VALUES (1);",
    };

    expect(applySqliteMigrations(db, [first])).toEqual([first.name]);
    expect(() => applySqliteMigrations(db, [first, broken])).toThrow();
    expect(tables()).toEqual(["__drizzle_migrations", "a"]);
    expect(applySqliteMigrations(db, [first])).toEqual([]);
  });
});
