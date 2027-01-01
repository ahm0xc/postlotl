import { createServerFn } from "@tanstack/react-start";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { requireProjectAccess, requireProjectCapability } from "./access";
import { db } from "./db";
import * as schema from "./db/schema";
import { normalizeDomainPattern } from "./ingest/domains";

const slugInput = z.object({ slug: z.string().min(1) });

const domainColumns = {
  id: schema.projectDomain.id,
  pattern: schema.projectDomain.pattern,
  createdAt: schema.projectDomain.createdAt,
};

export const listDomains = createServerFn({ method: "GET" })
  .validator(slugInput)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);

    return db
      .select(domainColumns)
      .from(schema.projectDomain)
      .where(eq(schema.projectDomain.projectId, access.project.id))
      .orderBy(asc(schema.projectDomain.pattern));
  });

export const addDomain = createServerFn({ method: "POST" })
  .validator(slugInput.extend({ pattern: z.string().min(1).max(253) }))
  .handler(async ({ data }) => {
    const access = await requireProjectCapability(data.slug, "settings");
    const pattern = normalizeDomainPattern(data.pattern);

    const [created] = await db
      .insert(schema.projectDomain)
      .values({ projectId: access.project.id, pattern })
      .onConflictDoNothing()
      .returning(domainColumns);

    if (created) {
      return created;
    }

    const [existing] = await db
      .select(domainColumns)
      .from(schema.projectDomain)
      .where(
        and(
          eq(schema.projectDomain.projectId, access.project.id),
          eq(schema.projectDomain.pattern, pattern),
        ),
      )
      .limit(1);

    return existing ?? null;
  });

export const removeDomain = createServerFn({ method: "POST" })
  .validator(slugInput.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const access = await requireProjectCapability(data.slug, "settings");

    await db
      .delete(schema.projectDomain)
      .where(
        and(
          eq(schema.projectDomain.projectId, access.project.id),
          eq(schema.projectDomain.id, data.id),
        ),
      );

    return { ok: true };
  });
