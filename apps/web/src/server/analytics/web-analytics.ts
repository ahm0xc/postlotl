import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireProjectAccess } from "../access";
import { queryAnalytics } from "../duckdb/client";
import { analyticsQuerySchema, resolveAnalyticsRange } from "./query";
import type { AnalyticsRunner } from "./sql";
import {
  queryOnlineVisitors,
  queryWebBreakdowns,
  queryWebSummary,
  queryWebTimeseries,
} from "./web-queries";

const runAnalytics: AnalyticsRunner = (sql, params) => queryAnalytics(sql, params);

export const getWebOverview = createServerFn({ method: "GET" })
  .validator(analyticsQuerySchema)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    const range = resolveAnalyticsRange(data);
    const scope = { projectId: access.project.id, range, filters: data.filters };
    const [summary, timeseries] = await Promise.all([
      queryWebSummary(runAnalytics, scope),
      queryWebTimeseries(runAnalytics, scope),
    ]);

    return {
      range: {
        start: range.start,
        end: range.end,
        previousStart: range.previousStart,
        previousEnd: range.previousEnd,
        bucket: range.bucket,
        timeZone: range.timeZone,
      },
      summary,
      timeseries,
    };
  });

export const getWebBreakdowns = createServerFn({ method: "GET" })
  .validator(analyticsQuerySchema)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    const range = resolveAnalyticsRange(data);

    return queryWebBreakdowns(runAnalytics, {
      projectId: access.project.id,
      range,
      filters: data.filters,
    });
  });

export const getOnlineVisitors = createServerFn({ method: "GET" })
  .validator(z.object({ slug: z.string().min(1).max(128) }))
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    const now = Date.now();

    return { visitors: await queryOnlineVisitors(runAnalytics, access.project.id, now), at: now };
  });
