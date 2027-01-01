import type { AnalyticsFilters, FilterKey } from "./filters";
import { fillBuckets, listBucketKeys, type ResolvedRange } from "./range";
import { buildSessionsCte } from "./sessions";
import { type AnalyticsRunner, createSqlParams, timestampParam, toNumber } from "./sql";

export const ONLINE_WINDOW_MS = 5 * 60_000;
export const BREAKDOWN_LIMIT = 10;

export type WebScope = {
  projectId: string;
  range: ResolvedRange;
  filters: AnalyticsFilters;
};

export type PeriodTotals = {
  visitors: number;
  pageviews: number;
  sessions: number;
  bounces: number;
  bounceRate: number | null;
  avgSessionDurationMs: number | null;
  viewsPerSession: number | null;
};

export type SummaryResult = {
  hasEvents: boolean;
  current: PeriodTotals;
  previous: PeriodTotals;
};

export type TimeseriesPoint = {
  bucket: string;
  visitors: number;
  pageviews: number;
  sessions: number;
};

export type BreakdownRow = {
  value: string | null;
  visitors: number;
  count: number;
};

export type BreakdownResult = {
  totalVisitors: number;
  dimensions: Record<FilterKey, BreakdownRow[]>;
};

type SummaryRow = {
  period: string;
  visitors: unknown;
  pageviews: unknown;
  sessions: unknown;
  bounces: unknown;
  avg_duration_ms: unknown;
  has_events: boolean;
};

const toTotals = (row: SummaryRow | undefined): PeriodTotals => {
  const sessions = toNumber(row?.sessions);
  const pageviews = toNumber(row?.pageviews);
  const bounces = toNumber(row?.bounces);

  return {
    visitors: toNumber(row?.visitors),
    pageviews,
    sessions,
    bounces,
    bounceRate: sessions > 0 ? bounces / sessions : null,
    avgSessionDurationMs: sessions > 0 ? toNumber(row?.avg_duration_ms) : null,
    viewsPerSession: sessions > 0 ? pageviews / sessions : null,
  };
};

export const queryWebSummary = async (
  run: AnalyticsRunner,
  { projectId, range, filters }: WebScope,
): Promise<SummaryResult> => {
  const params = createSqlParams();
  const cte = buildSessionsCte(
    { projectId, start: range.previousStart, end: range.end, filters },
    params,
  );
  const start = params.add(timestampParam(range.start));
  const previousStart = params.add(timestampParam(range.previousStart));
  const end = params.add(timestampParam(range.end));
  const project = params.add(projectId);

  const rows = await run<SummaryRow>(
    `
    WITH ${cte},
    periods AS (
      SELECT
        CASE WHEN started_at >= ${start} THEN 'current' ELSE 'previous' END AS period,
        visitor_id, pageviews, started_at, ended_at
      FROM filtered_sessions
      WHERE started_at >= ${previousStart} AND started_at < ${end}
    )
    SELECT
      labels.period,
      count(DISTINCT p.visitor_id) AS visitors,
      coalesce(sum(p.pageviews), 0) AS pageviews,
      count(p.visitor_id) AS sessions,
      count(p.visitor_id) FILTER (WHERE p.pageviews = 1) AS bounces,
      avg(date_diff('millisecond', p.started_at, p.ended_at)) AS avg_duration_ms,
      (SELECT count(*) > 0 FROM (SELECT 1 FROM events WHERE project_id = ${project} LIMIT 1)) AS has_events
    FROM (VALUES ('current'), ('previous')) AS labels(period)
    LEFT JOIN periods p ON p.period = labels.period
    GROUP BY labels.period
    `,
    params.values,
  );

  const byPeriod = new Map(rows.map((row) => [row.period, row]));

  return {
    hasEvents: rows.some((row) => row.has_events),
    current: toTotals(byPeriod.get("current")),
    previous: toTotals(byPeriod.get("previous")),
  };
};

export const queryWebTimeseries = async (
  run: AnalyticsRunner,
  { projectId, range, filters }: WebScope,
): Promise<TimeseriesPoint[]> => {
  const params = createSqlParams();
  const cte = buildSessionsCte({ projectId, start: range.start, end: range.end, filters }, params);
  const start = params.add(timestampParam(range.start));
  const end = params.add(timestampParam(range.end));
  const timeZone = params.add(range.timeZone);
  const format = params.add(range.bucket === "hour" ? "%Y-%m-%dT%H" : "%Y-%m-%d");

  const rows = await run<{
    bucket: string;
    visitors: unknown;
    pageviews: unknown;
    sessions: unknown;
  }>(
    `
    WITH ${cte}
    SELECT
      strftime(started_at AT TIME ZONE ${timeZone}, ${format}) AS bucket,
      count(DISTINCT visitor_id) AS visitors,
      sum(pageviews) AS pageviews,
      count(*) AS sessions
    FROM filtered_sessions
    WHERE started_at >= ${start} AND started_at < ${end}
    GROUP BY bucket
    `,
    params.values,
  );

  return fillBuckets(
    listBucketKeys(range),
    rows.map((row) => ({
      bucket: row.bucket,
      visitors: toNumber(row.visitors),
      pageviews: toNumber(row.pageviews),
      sessions: toNumber(row.sessions),
    })),
    (bucket) => ({ bucket, visitors: 0, pageviews: 0, sessions: 0 }),
  );
};

const sessionDimensions = [
  "entry_page",
  "exit_page",
  "referrer",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "country",
  "browser",
  "os",
  "device_type",
] as const satisfies readonly FilterKey[];

const emptyDimensions = (): Record<FilterKey, BreakdownRow[]> => ({
  page: [],
  entry_page: [],
  exit_page: [],
  referrer: [],
  utm_source: [],
  utm_medium: [],
  utm_campaign: [],
  country: [],
  browser: [],
  os: [],
  device_type: [],
});

export const queryWebBreakdowns = async (
  run: AnalyticsRunner,
  { projectId, range, filters }: WebScope,
  limit = BREAKDOWN_LIMIT,
): Promise<BreakdownResult> => {
  const params = createSqlParams();
  const cte = buildSessionsCte({ projectId, start: range.start, end: range.end, filters }, params);
  const start = params.add(timestampParam(range.start));
  const end = params.add(timestampParam(range.end));
  const rowLimit = params.add(limit);
  const sessionUnions = sessionDimensions
    .map(
      (dimension) =>
        `SELECT '${dimension}' AS dimension, ${dimension} AS value, visitor_id FROM current_sessions`,
    )
    .join("\n      UNION ALL ");

  const rows = await run<{
    dimension: FilterKey;
    value: string | null;
    visitors: unknown;
    hits: unknown;
    total_visitors: unknown;
  }>(
    `
    WITH ${cte},
    current_sessions AS (
      SELECT * FROM filtered_sessions WHERE started_at >= ${start} AND started_at < ${end}
    ),
    dimension_values AS (
      SELECT 'page' AS dimension, e.path AS value, c.visitor_id
      FROM scoped_events e
      JOIN current_sessions c USING (session_id)
      WHERE e.type = 'pageview'
      UNION ALL ${sessionUnions}
    ),
    ranked AS (
      SELECT
        dimension,
        value,
        count(DISTINCT visitor_id) AS visitors,
        count(*) AS hits,
        row_number() OVER (
          PARTITION BY dimension
          ORDER BY count(DISTINCT visitor_id) DESC, count(*) DESC, value NULLS LAST
        ) AS position
      FROM dimension_values
      GROUP BY dimension, value
    )
    SELECT dimension, value, visitors, hits,
      (SELECT count(DISTINCT visitor_id) FROM current_sessions) AS total_visitors
    FROM ranked
    WHERE position <= ${rowLimit}
    ORDER BY dimension, position
    `,
    params.values,
  );

  const dimensions = emptyDimensions();

  for (const row of rows) {
    dimensions[row.dimension].push({
      value: row.value,
      visitors: toNumber(row.visitors),
      count: toNumber(row.hits),
    });
  }

  return { totalVisitors: toNumber(rows[0]?.total_visitors), dimensions };
};

export const queryOnlineVisitors = async (
  run: AnalyticsRunner,
  projectId: string,
  now: number,
): Promise<number> => {
  const params = createSqlParams();
  const project = params.add(projectId);
  const since = params.add(timestampParam(now - ONLINE_WINDOW_MS));
  const until = params.add(timestampParam(now + ONLINE_WINDOW_MS));
  const rows = await run<{ visitors: unknown }>(
    `SELECT count(DISTINCT visitor_id) AS visitors FROM events WHERE project_id = ${project} AND occurred_at >= ${since} AND occurred_at < ${until}`,
    params.values,
  );

  return toNumber(rows[0]?.visitors);
};
