import { createFileRoute } from "@tanstack/react-router";
import { sql } from "drizzle-orm";

import { db } from "~/server/db";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        try {
          await db.get(sql`select 1`);
          return Response.json({ status: "ok", sqlite: { healthy: true } });
        } catch {
          return Response.json({ status: "error", sqlite: { healthy: false } }, { status: 503 });
        }
      },
    },
  },
});
