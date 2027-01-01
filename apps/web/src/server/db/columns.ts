import { sql } from "drizzle-orm";
import { integer } from "drizzle-orm/sqlite-core";

const currentEpochMs = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const timestampMs = (name: string) => integer(name, { mode: "timestamp_ms" });

export const createdAtColumn = (name = "created_at") =>
  timestampMs(name).default(currentEpochMs).notNull();

export const updatedAtColumn = (name = "updated_at") =>
  timestampMs(name)
    .default(currentEpochMs)
    .$onUpdate(() => new Date())
    .notNull();
