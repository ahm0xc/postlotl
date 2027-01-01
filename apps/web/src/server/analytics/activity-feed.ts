import { createServerFn } from "@tanstack/react-start";

import { requireProjectAccess } from "../access";
import { queryAnalytics } from "../duckdb/client";
import { type ActivityScope, queryActivityNewer, queryActivityPage } from "./activity-queries";
import {
  type ActivityQuery,
  activityNewerInputSchema,
  activityPageInputSchema,
  decodeActivityCursor,
} from "./activity-query";
import { resolveRange } from "./range";
import type { AnalyticsRunner } from "./sql";

const runAnalytics: AnalyticsRunner = (sql, params) => queryAnalytics(sql, params);

const resolveScope = async (query: ActivityQuery): Promise<ActivityScope> => {
  const access = await requireProjectAccess(query.slug);
  const range = resolveRange(query.range, query.timeZone, Date.now());

  return {
    projectId: access.project.id,
    start: range.start,
    end: query.range.preset === "custom" ? range.end : null,
    filters: query.filters,
  };
};

export const getActivityPage = createServerFn({ method: "GET" })
  .validator(activityPageInputSchema)
  .handler(async ({ data }) =>
    queryActivityPage(runAnalytics, await resolveScope(data), {
      before: data.before ? decodeActivityCursor(data.before) : null,
      limit: data.limit,
    }),
  );

export const getNewerActivity = createServerFn({ method: "GET" })
  .validator(activityNewerInputSchema)
  .handler(async ({ data }) =>
    queryActivityNewer(runAnalytics, await resolveScope(data), {
      after: data.after ? decodeActivityCursor(data.after) : null,
      limit: data.limit,
    }),
  );
