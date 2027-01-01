import { createFileRoute } from "@tanstack/react-router";

import { handleCollect, handleCollectOptions } from "~/server/ingest/collect";
import { isCollectType } from "~/server/ingest/schemas";

export const Route = createFileRoute("/api/collect/$type")({
  server: {
    handlers: {
      OPTIONS: ({ request }) => handleCollectOptions(request),
      POST: ({ request, params }) =>
        isCollectType(params.type)
          ? handleCollect(request, params.type)
          : new Response(null, { status: 404 }),
    },
  },
});
