import { z } from "zod";

import { filtersSchema } from "./filters";
import { rangeSchema, resolveRange, type ResolvedRange } from "./range";
import { timeZoneSchema } from "./timezone";

export const analyticsQuerySchema = z.object({
  slug: z.string().min(1).max(128),
  range: rangeSchema,
  timeZone: timeZoneSchema,
  filters: filtersSchema.default({}),
});

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export const resolveAnalyticsRange = (query: AnalyticsQuery, now = Date.now()): ResolvedRange =>
  resolveRange(query.range, query.timeZone, now);
