import { createFileRoute } from "@tanstack/react-router";
import { sql } from "drizzle-orm";

import { db } from "~/server/db";
import { queryAnalytics } from "~/server/duckdb/client";
import { getDrainStatus } from "~/server/duckdb/drain-loop";

const checkSqlite = async () => {
  try {
    const row = await db.get<{ backlog: number }>(sql`select count(*) as backlog from event_spool`);
    return { healthy: true, spoolBacklog: row?.backlog ?? 0 };
  } catch {
    return { healthy: false, spoolBacklog: null };
  }
};

const checkDuckDb = async () => {
  try {
    await queryAnalytics("select 1");
    return { healthy: true };
  } catch {
    return { healthy: false };
  }
};

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const [sqlite, duckdb] = await Promise.all([checkSqlite(), checkDuckDb()]);
        const healthy = sqlite.healthy && duckdb.healthy;

        return Response.json(
          {
            status: healthy ? "ok" : "error",
            sqlite: { healthy: sqlite.healthy },
            duckdb: { healthy: duckdb.healthy },
            spool: { backlog: sqlite.spoolBacklog, drain: getDrainStatus() },
          },
          { status: healthy ? 200 : 503 },
        );
      },
    },
  },
});
