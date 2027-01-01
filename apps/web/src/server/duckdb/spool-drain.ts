import {
  type DuckDBConnection,
  DuckDBDataChunk,
  type DuckDBType,
  type DuckDBValue,
} from "@duckdb/node-api";
import type Database from "better-sqlite3";

import { createEventRowEncoder, EVENTS_TABLE } from "./event-row";
import {
  identifyLinkFrom,
  keepLatestLink,
  type PersonVisitorLink,
  upsertPersonVisitorLinks,
} from "./person-visitor";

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

const alignSpoolSequence = (
  sqlite: Database.Database,
  cursor: number,
  logger: Pick<Console, "warn">,
): void => {
  const sequence =
    sqlite
      .prepare<[], { seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'event_spool'")
      .get()?.seq ?? 0;

  if (sequence >= cursor) {
    return;
  }

  logger.warn(
    `[spool-drain] spool id sequence ${sequence} is behind the DuckDB cursor ${cursor}; renumbering pending spool rows above it`,
  );

  sqlite.transaction(() => {
    sqlite.prepare("UPDATE event_spool SET id = id + ?").run(cursor);
    const { maxId } = sqlite
      .prepare<[], { maxId: number | null }>("SELECT max(id) AS maxId FROM event_spool")
      .get()!;
    const nextSequence = Math.max(maxId ?? 0, cursor);
    const updated = sqlite
      .prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'event_spool'")
      .run(nextSequence);

    if (updated.changes === 0) {
      sqlite
        .prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('event_spool', ?)")
        .run(nextSequence);
    }
  })();
};

export const createSpoolDrain = async ({
  sqlite,
  duckdb,
  batchSize,
  logger = console,
}: SpoolDrainOptions): Promise<() => Promise<SpoolDrainResult>> => {
  const encoder = await createEventRowEncoder(duckdb);
  alignSpoolSequence(sqlite, await readCursor(duckdb), logger);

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
    const links = new Map<string, PersonVisitorLink>();
    let skipped = 0;

    for (const { id, payload } of batch) {
      try {
        const event: unknown = JSON.parse(payload);
        rows.push(encoder.encode(event));
        const link = identifyLinkFrom(event);

        if (link) {
          keepLatestLink(links, link);
        }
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

      await upsertPersonVisitorLinks(duckdb, [...links.values()]);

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
