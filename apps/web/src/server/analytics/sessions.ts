import { type AnalyticsFilters, buildSessionFilterClause } from "./filters";
import { type SqlParams, timestampParam } from "./sql";

export const SESSION_SPAN_LIMIT_MS = 24 * 3_600_000;

export type SessionScope = {
  projectId: string;
  start: number;
  end: number;
  filters: AnalyticsFilters;
};

const firstTagged = (column: string) =>
  `arg_min(${column}, occurred_at) FILTER (WHERE type = 'pageview' AND ${column} IS NOT NULL)`;

export const buildSessionsCte = (scope: SessionScope, params: SqlParams): string => {
  const project = params.add(scope.projectId);
  const scanStart = params.add(timestampParam(scope.start - SESSION_SPAN_LIMIT_MS));
  const scanEnd = params.add(timestampParam(scope.end + SESSION_SPAN_LIMIT_MS));
  const filterClause = buildSessionFilterClause(scope.filters, params, "s");
  const onPageview = "FILTER (WHERE type = 'pageview')";

  return `
    scoped_events AS (
      SELECT session_id, visitor_id, type, occurred_at, path, referrer_domain,
        utm_source, utm_medium, utm_campaign, country, browser, os, device_type
      FROM events
      WHERE project_id = ${project}
        AND type IN ('pageview', 'event')
        AND occurred_at >= ${scanStart}
        AND occurred_at < ${scanEnd}
    ),
    sessions AS (
      SELECT
        session_id,
        arg_min(visitor_id, occurred_at) AS visitor_id,
        min(occurred_at) AS started_at,
        max(occurred_at) AS ended_at,
        count(*) ${onPageview} AS pageviews,
        arg_min(path, occurred_at) ${onPageview} AS entry_page,
        arg_max(path, occurred_at) ${onPageview} AS exit_page,
        list(DISTINCT path) ${onPageview} AS paths,
        ${firstTagged("referrer_domain")} AS referrer,
        ${firstTagged("utm_source")} AS utm_source,
        ${firstTagged("utm_medium")} AS utm_medium,
        ${firstTagged("utm_campaign")} AS utm_campaign,
        arg_min(country, occurred_at) ${onPageview} AS country,
        arg_min(browser, occurred_at) ${onPageview} AS browser,
        arg_min(os, occurred_at) ${onPageview} AS os,
        arg_min(device_type, occurred_at) ${onPageview} AS device_type
      FROM scoped_events
      GROUP BY session_id
      HAVING count(*) ${onPageview} > 0
    ),
    filtered_sessions AS (
      SELECT * FROM sessions s WHERE ${filterClause}
    )`;
};
