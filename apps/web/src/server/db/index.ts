import { mkdirSync } from "node:fs";

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import { env } from "../env";
import { relations } from "./relations";

const openSqlite = (path: string): Database.Database => {
  mkdirSync(env.DATA_DIR, { recursive: true });

  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  return sqlite;
};

const globalForDb = globalThis as typeof globalThis & {
  postlotlSqlite?: Database.Database;
};

const sqlite = (globalForDb.postlotlSqlite ??= openSqlite(env.SQLITE_PATH));

export const db = drizzle({ client: sqlite, relations });

export type Db = typeof db;
export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
