import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { type DuckDBConnection, DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";

import { env } from "../env";
import { applyDuckDbMigrations } from "./migrations";

export type DuckDbHandle = {
  instance: DuckDBInstance;
  writer: DuckDBConnection;
};

export type AnalyticsQueryParams = Record<string, DuckDBValue> | DuckDBValue[];

export const duckDbOptions = {
  TimeZone: "UTC",
  autoinstall_known_extensions: "false",
};

const globalForDuckDb = globalThis as typeof globalThis & {
  postlotlDuckDb?: Promise<DuckDbHandle>;
};

const openDuckDb = async (): Promise<DuckDbHandle> => {
  mkdirSync(dirname(env.DUCKDB_PATH), { recursive: true });

  const instance = await DuckDBInstance.create(env.DUCKDB_PATH, duckDbOptions);
  const writer = await instance.connect();

  try {
    const applied = await applyDuckDbMigrations(writer);

    if (applied.length > 0) {
      console.info(`[duckdb] applied migrations: ${applied.join(", ")}`);
    }
  } catch (error) {
    writer.closeSync();
    instance.closeSync();
    throw error;
  }

  return { instance, writer };
};

export const getDuckDb = (): Promise<DuckDbHandle> => {
  globalForDuckDb.postlotlDuckDb ??= openDuckDb().catch((error: unknown) => {
    globalForDuckDb.postlotlDuckDb = undefined;
    throw error;
  });

  return globalForDuckDb.postlotlDuckDb;
};

export const queryAnalytics = async <Row extends Record<string, unknown>>(
  sql: string,
  params?: AnalyticsQueryParams,
): Promise<Row[]> => {
  const { instance } = await getDuckDb();
  const connection = await instance.connect();

  try {
    const reader = await connection.runAndReadAll(sql, params);
    return reader.getRowObjectsJS() as Row[];
  } finally {
    connection.closeSync();
  }
};

export const closeDuckDb = async (): Promise<void> => {
  const pending = globalForDuckDb.postlotlDuckDb;

  if (!pending) {
    return;
  }

  globalForDuckDb.postlotlDuckDb = undefined;
  const { instance, writer } = await pending;
  writer.closeSync();
  instance.closeSync();
};
