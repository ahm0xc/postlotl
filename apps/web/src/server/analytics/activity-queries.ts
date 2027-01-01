import { timestampTZValue } from "@duckdb/node-api";

import {
  type ActivityCursor,
  type ActivityEvent,
  type ActivityEventType,
  type ActivityFilters,
  type ActivityNewer,
  type ActivityPage,
  type EventData,
  type JsonValue,
  defaultActivityEventTypes,
  encodeActivityCursor,
} from "./activity-query";
import {
  type AnalyticsRunner,
  createSqlParams,
  type SqlParams,
  timestampParam,
  toNumber,
} from "./sql";

export type ActivityScope = {
  projectId: string;
  start: number;
  end: number | null;
  filters: ActivityFilters;
};

type ActivityRow = {
  id: string;
  occurred_us: bigint | number;
  received_ms: unknown;
  type: ActivityEventType;
  session_id: string;
  visitor_id: string;
  person_distinct_id: string | null;
  event_distinct_id: string | null;
  name: string | null;
  url: string;
  hostname: string | null;
  path: string;
  query: string | null;
  hash: string | null;
  referrer_domain: string | null;
  referrer_path: string | null;
  title: string;
  screen: string;
  language: string;
  timezone: string;
  browser: string | null;
  browser_version: string | null;
  os: string | null;
  device_type: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  click_id_type: string | null;
  click_id: string | null;
  data: string | null;
  lcp: number | null;
  inp: number | null;
  cls: number | null;
  fcp: number | null;
  ttfb: number | null;
  duration: number | null;
  error_name: string | null;
  error_message: string | null;
  error_stack: string | null;
  error_source: string | null;
  error_line: number | null;
  error_column: number | null;
  heatmap_x: number | null;
  heatmap_y: number | null;
  heatmap_scroll_pct: number | null;
  heatmap_selector: string | null;
  user_agent: string;
};

const SELECT_COLUMNS = `
  e.id::VARCHAR AS id,
  epoch_us(e.occurred_at) AS occurred_us,
  epoch_ms(e.received_at) AS received_ms,
  e.type, e.session_id, e.visitor_id,
  pv.distinct_id AS person_distinct_id,
  e.distinct_id AS event_distinct_id,
  e.name, e.url, e.hostname, e.path, e.query, e.hash, e.referrer_domain, e.referrer_path,
  e.title, e.screen, e.language, e.timezone, e.browser, e.browser_version, e.os, e.device_type,
  e.country, e.region, e.city, e.utm_source, e.utm_medium, e.utm_campaign, e.utm_term,
  e.utm_content, e.click_id_type, e.click_id, e.data::VARCHAR AS data,
  e.lcp, e.inp, e.cls, e.fcp, e.ttfb, e.duration,
  e.error_name, e.error_message, e.error_stack, e.error_source, e.error_line, e.error_column,
  e.heatmap_x, e.heatmap_y, e.heatmap_scroll_pct, e.heatmap_selector, e.user_agent`;

const FROM_EVENTS = `
  FROM events e
  LEFT JOIN person_visitor pv ON pv.project_id = e.project_id AND pv.visitor_id = e.visitor_id`;

const parseData = (value: string | null): EventData | null => {
  if (value === null) {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as JsonValue;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : { value: parsed };
  } catch {
    return { value };
  }
};

const toEvent = (row: ActivityRow): ActivityEvent => ({
  id: row.id,
  cursor: encodeActivityCursor(row.occurred_us, row.id),
  type: row.type,
  occurredAt: Math.floor(Number(row.occurred_us) / 1000),
  receivedAt: toNumber(row.received_ms),
  sessionId: row.session_id,
  visitorId: row.visitor_id,
  personDistinctId: row.person_distinct_id,
  eventDistinctId: row.event_distinct_id,
  name: row.name,
  url: row.url,
  hostname: row.hostname,
  path: row.path,
  query: row.query,
  hash: row.hash,
  referrerDomain: row.referrer_domain,
  referrerPath: row.referrer_path,
  title: row.title,
  screen: row.screen,
  language: row.language,
  timezone: row.timezone,
  browser: row.browser,
  browserVersion: row.browser_version,
  os: row.os,
  deviceType: row.device_type,
  country: row.country,
  region: row.region,
  city: row.city,
  utmSource: row.utm_source,
  utmMedium: row.utm_medium,
  utmCampaign: row.utm_campaign,
  utmTerm: row.utm_term,
  utmContent: row.utm_content,
  clickIdType: row.click_id_type,
  clickId: row.click_id,
  data: parseData(row.data),
  lcp: row.lcp,
  inp: row.inp,
  cls: row.cls,
  fcp: row.fcp,
  ttfb: row.ttfb,
  duration: row.duration,
  errorName: row.error_name,
  errorMessage: row.error_message,
  errorStack: row.error_stack,
  errorSource: row.error_source,
  errorLine: row.error_line,
  errorColumn: row.error_column,
  heatmapX: row.heatmap_x,
  heatmapY: row.heatmap_y,
  heatmapScrollPct: row.heatmap_scroll_pct,
  heatmapSelector: row.heatmap_selector,
  userAgent: row.user_agent,
});

export const buildActivityWhere = (scope: ActivityScope, params: SqlParams): string => {
  const { filters } = scope;
  const types =
    filters.types && filters.types.length > 0 ? filters.types : defaultActivityEventTypes;
  const conditions = [
    `e.project_id = ${params.add(scope.projectId)}`,
    `e.occurred_at >= ${params.add(timestampParam(scope.start))}`,
    `e.type IN (${types.map((type) => params.add(type)).join(", ")})`,
  ];

  if (scope.end !== null) {
    conditions.push(`e.occurred_at < ${params.add(timestampParam(scope.end))}`);
  }

  if (filters.name !== undefined) {
    conditions.push(`e.name = ${params.add(filters.name)}`);
  }

  if (filters.path !== undefined) {
    conditions.push(`e.path = ${params.add(filters.path)}`);
  }

  if (filters.visitor !== undefined) {
    conditions.push(`e.visitor_id = ${params.add(filters.visitor)}`);
  }

  if (filters.session !== undefined) {
    conditions.push(`e.session_id = ${params.add(filters.session)}`);
  }

  if (filters.person !== undefined) {
    conditions.push(`pv.distinct_id = ${params.add(filters.person)}`);
  }

  if (filters.search !== undefined) {
    const needle = `lower(${params.add(filters.search)})`;
    const columns = ["e.name", "e.path", "e.title", "e.error_message"];
    conditions.push(
      `(${columns.map((column) => `contains(lower(coalesce(${column}, '')), ${needle})`).join(" OR ")})`,
    );
  }

  return conditions.join("\n    AND ");
};

const cursorCondition = (
  cursor: ActivityCursor,
  direction: "older" | "newer",
  params: SqlParams,
): string => {
  const at = params.add(timestampTZValue(cursor.micros));
  const id = `CAST(${params.add(cursor.id)} AS UUID)`;
  const operator = direction === "older" ? "<" : ">";
  const bound = direction === "older" ? "<=" : ">=";

  return `e.occurred_at ${bound} ${at} AND (e.occurred_at ${operator} ${at} OR e.id ${operator} ${id})`;
};

const projectHasEvents = async (run: AnalyticsRunner, projectId: string): Promise<boolean> => {
  const params = createSqlParams();
  const rows = await run<{ found: number }>(
    `SELECT 1 AS found FROM events WHERE project_id = ${params.add(projectId)} LIMIT 1`,
    params.values,
  );

  return rows.length > 0;
};

export const queryActivityPage = async (
  run: AnalyticsRunner,
  scope: ActivityScope,
  { before, limit }: { before: ActivityCursor | null; limit: number },
): Promise<ActivityPage> => {
  const params = createSqlParams();
  const where = buildActivityWhere(scope, params);
  const cursor = before ? `\n    AND ${cursorCondition(before, "older", params)}` : "";
  const rowLimit = params.add(limit + 1);

  const rows = await run<ActivityRow>(
    `SELECT ${SELECT_COLUMNS}
    ${FROM_EVENTS}
    WHERE ${where}${cursor}
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT ${rowLimit}`,
    params.values,
  );

  const events = rows.slice(0, limit).map(toEvent);
  const hasMore = rows.length > limit;

  return {
    events,
    nextCursor: hasMore ? (events.at(-1)?.cursor ?? null) : null,
    projectHasEvents:
      events.length > 0 || before !== null ? true : await projectHasEvents(run, scope.projectId),
  };
};

export const queryActivityNewer = async (
  run: AnalyticsRunner,
  scope: ActivityScope,
  { after, limit }: { after: ActivityCursor | null; limit: number },
): Promise<ActivityNewer> => {
  const params = createSqlParams();
  const where = buildActivityWhere(scope, params);
  const cursor = after ? `\n    AND ${cursorCondition(after, "newer", params)}` : "";
  const rowLimit = params.add(limit + 1);

  const rows = await run<ActivityRow>(
    `SELECT ${SELECT_COLUMNS}
    ${FROM_EVENTS}
    WHERE ${where}${cursor}
    ORDER BY e.occurred_at ASC, e.id ASC
    LIMIT ${rowLimit}`,
    params.values,
  );

  return {
    events: rows.slice(0, limit).map(toEvent).toReversed(),
    hasMore: rows.length > limit,
  };
};
