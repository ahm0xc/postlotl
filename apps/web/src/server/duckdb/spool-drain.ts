import {
  type DuckDBConnection,
  DuckDBDataChunk,
  type DuckDBType,
  type DuckDBValue,
} from "@duckdb/node-api";
import type Database from "better-sqlite3";

import { createEventRowEncoder, EVENTS_TABLE } from "./event-row";

const CHUNK_ROWS = 2048;

export type SpoolDrainResult = { read: number; inserted: number; skipped: number };

export type SpoolDrainOptions = {
  sqlite: Database.Database;
  duckdb: DuckDBConnection;
  batchSize: number;
  logger?: Pick<Console, "warn">;
};

type SpoolRow = { id: number; payload: string };

const readCursor = async (duckdb: DuckDBConnection): Promise<number> => {
  const reader = await duckdb.runAndReadAll("SELECT last_spool_id FROM spool_cursor WHERE id = 1");
  const value = reader.getRowsJS()[0]?.[0];

  if (value === undefined || value === null) {
    throw new Error("spool_cursor row is missing");
  }

  return Number(value);
};

const appendRows = async (
  duckdb: DuckDBConnection,
  types: readonly DuckDBType[],
  rows: DuckDBValue[][],
): Promise<void> => {
  const appender = await duckdb.createAppender(EVENTS_TABLE);

  try {
    for (let start = 0; start < rows.length; start += CHUNK_ROWS) {
      const slice = rows.slice(start, start + CHUNK_ROWS);
      const chunk = DuckDBDataChunk.create(types, slice.length);
      chunk.setRows(slice);
      appender.appendDataChunk(chunk);
    }

    appender.flushSync();
  } finally {
    appender.closeSync();
  }
};

export const createSpoolDrain = async ({
  sqlite,
  duckdb,
  batchSize,
  logger = console,
}: SpoolDrainOptions): Promise<() => Promise<SpoolDrainResult>> => {
  const encoder = await createEventRowEncoder(duckdb);
  const selectBatch = sqlite.prepare<[number, number], SpoolRow>(
    "SELECT id, payload FROM event_spool WHERE id > ? ORDER BY id LIMIT ?",
  );
  const deleteThrough = sqlite.prepare<[number]>("DELETE FROM event_spool WHERE id <= ?");

  return async () => {
    const cursor = await readCursor(duckdb);
    deleteThrough.run(cursor);

    const batch = selectBatch.all(cursor, batchSize);
    const lastId = batch.at(-1)?.id;

    if (lastId === undefined) {
      return { read: 0, inserted: 0, skipped: 0 };
    }

    const rows: DuckDBValue[][] = [];
    let skipped = 0;

    for (const { id, payload } of batch) {
      try {
        rows.push(encoder.encode(JSON.parse(payload)));
      } catch (error) {
        skipped++;
        logger.warn(`[spool-drain] skipping malformed spool row ${id}:`, (error as Error).message);
      }
    }

    await duckdb.run("BEGIN TRANSACTION");

    try {
      if (rows.length > 0) {
        await appendRows(duckdb, encoder.types, rows);
      }

      await duckdb.run("UPDATE spool_cursor SET last_spool_id = $lastId WHERE id = 1", {
        lastId: BigInt(lastId),
      });
      await duckdb.run("COMMIT");
    } catch (error) {
      await duckdb.run("ROLLBACK").catch(() => undefined);
      throw error;
    }

    deleteThrough.run(lastId);

    return { read: batch.length, inserted: rows.length, skipped };
  };
};
