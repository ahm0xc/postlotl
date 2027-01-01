import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireProjectAccess } from "./access";
import { env } from "./env";

const slugInput = z.object({ slug: z.string().min(1) });

export const getTrackingSetup = createServerFn({ method: "GET" })
  .validator(slugInput)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);

    return {
      projectSlug: access.project.slug,
      scriptUrl: env.TRACKER_SCRIPT_URL ?? null,
      ingestUrl: env.INGEST_URL ?? null,
    };
  });
