import { listValue } from "@duckdb/node-api";

import type { ListCursor, SessionCursor } from "./people-cursor";
import type { PeopleSort, ProfileSubject } from "./people-params";
import { type AnalyticsRunner, createSqlParams, type SqlParams, toNumber } from "./sql";

export const PROFILE_TOP_LIMIT = 10;
export const PROFILE_VISITOR_LIMIT = 50;
export const SESSION_EVENT_LIMIT = 500;

export type ActivityStats = {
  firstSeen: number | null;
  lastSeen: number | null;
  sessions: number;
  pageviews: number;
  events: number;
};

export type LastDevice = {
  country: string | null;
  deviceType: string | null;
  browser: string | null;
  os: string | null;
};

export type IdentifiedActivityRow = ActivityStats &
  LastDevice & { distinctId: string; sortValue: number };

export type AnonymousVisitorRow = ActivityStats &
  LastDevice & { visitorId: string; sortValue: number };

type ActivityRow = {
  first_seen: unknown;
  last_seen: unknown;
  sessions: unknown;
  pageviews: unknown;
  events: unknown;
  country: string | null;
  device_type: string | null;
  browser: string | null;
  os: string | null;
  sort_value: unknown;
};

const optionalMs = (value: unknown): number | null =>
  value === null || value === undefined ? null : toNumber(value);

const activityAggregates = `
  epoch_ms(min(e.occurred_at)) AS first_seen,
  epoch_ms(max(e.occurred_at)) AS last_seen,
  count(DISTINCT e.session_id) FILTER (WHERE e.type = 'pageview') AS sessions,
  count(*) FILTER (WHERE e.type = 'pageview') AS pageviews,
  count(*) FILTER (WHERE e.type IN ('pageview', 'event')) AS events,
  arg_max(e.country, e.occurred_at) FILTER (WHERE e.type = 'pageview') AS country,
  arg_max(e.device_type, e.occurred_at) FILTER (WHERE e.type = 'pageview') AS device_type,
  arg_max(e.browser, e.occurred_at) FILTER (WHERE e.type = 'pageview') AS browser,
  arg_max(e.os, e.occurred_at) FILTER (WHERE e.type = 'pageview') AS os`;

const sortColumns: Record<PeopleSort, string> = {
  last_seen: "last_seen",
  first_seen: "first_seen",
  events: "events",
};

const toActivity = (row: ActivityRow): ActivityStats & LastDevice & { sortValue: number } => ({
  firstSeen: optionalMs(row.first_seen),
  lastSeen: optionalMs(row.last_seen),
  sessions: toNumber(row.sessions),
  pageviews: toNumber(row.pageviews),
  events: toNumber(row.events),
  country: row.country,
  deviceType: row.device_type,
  browser: row.browser,
  os: row.os,
  sortValue: toNumber(row.sort_value),
});

const keysetClause = (cursor: ListCursor | null, keyColumn: string, params: SqlParams) =>
  cursor
    ? `WHERE sort_value < ${params.add(cursor.value)} OR (sort_value = ${params.add(cursor.value)} AND ${keyColumn} > ${params.add(cursor.key)})`
    : "";

export type IdentifiedPageQuery = {
  projectId: string;
  sort: PeopleSort;
  after: ListCursor | null;
  limit: number;
  distinctIds: readonly string[] | null;
};

export const queryIdentifiedActivity = async (
  run: AnalyticsRunner,
  { projectId, sort, after, limit, distinctIds }: IdentifiedPageQuery,
): Promise<IdentifiedActivityRow[]> => {
  if (distinctIds && distinctIds.length === 0) {
    return [];
  }

  const params = createSqlParams();
  const project = params.add(projectId);
  const restrict = distinctIds
    ? `AND list_contains(${params.add(listValue([...distinctIds]))}::VARCHAR[], distinct_id)`
    : "";
  const keyset = keysetClause(after, "distinct_id", params);
  const rowLimit = params.add(limit);

  const rows = await run<ActivityRow & { distinct_id: string }>(
    `
    WITH linked AS (
      SELECT visitor_id, distinct_id
      FROM person_visitor
      WHERE project_id = ${project} ${restrict}
    ),
    per_person AS (
      SELECT l.distinct_id, ${activityAggregates}
      FROM events e
      JOIN linked l ON l.visitor_id = e.visitor_id
      WHERE e.project_id = ${project}
      GROUP BY l.distinct_id
    ),
    ranked AS (
      SELECT *, ${sortColumns[sort]} AS sort_value FROM per_person
    )
    SELECT * FROM ranked
    ${keyset}
    ORDER BY sort_value DESC, distinct_id ASC
    LIMIT ${rowLimit}
    `,
    params.values,
  );

  return rows.map((row) => ({ distinctId: row.distinct_id, ...toActivity(row) }));
};

export const queryActiveDistinctIds = async (
  run: AnalyticsRunner,
  projectId: string,
  distinctIds: readonly string[],
): Promise<Set<string>> => {
  if (distinctIds.length === 0) {
    return new Set();
  }

  const params = createSqlParams();
  const project = params.add(projectId);
  const ids = params.add(listValue([...distinctIds]));
  const rows = await run<{ distinct_id: string }>(
    `
    SELECT DISTINCT pv.distinct_id
    FROM person_visitor pv
    SEMI JOIN events e ON e.project_id = pv.project_id AND e.visitor_id = pv.visitor_id
    WHERE pv.project_id = ${project} AND list_contains(${ids}::VARCHAR[], pv.distinct_id)
    `,
    params.values,
  );

  return new Set(rows.map((row) => row.distinct_id));
};

export type AnonymousPageQuery = {
  projectId: string;
  sort: PeopleSort;
  after: ListCursor | null;
  limit: number;
  search: string | null;
};

const anonymousVisitorsCte = (
  projectId: string,
  search: string | null,
  params: SqlParams,
): string => {
  const project = params.add(projectId);
  const searchClause = search ? `AND strpos(lower(e.visitor_id), ${params.add(search)}) > 0` : "";

  return `
    anonymous AS (
      SELECT e.visitor_id, ${activityAggregates}
      FROM events e
      LEFT JOIN person_visitor pv ON pv.project_id = e.project_id AND pv.visitor_id = e.visitor_id
      WHERE e.project_id = ${project} AND pv.visitor_id IS NULL ${searchClause}
      GROUP BY e.visitor_id
    )`;
};

export const queryAnonymousVisitors = async (
  run: AnalyticsRunner,
  { projectId, sort, after, limit, search }: AnonymousPageQuery,
): Promise<AnonymousVisitorRow[]> => {
  const params = createSqlParams();
  const cte = anonymousVisitorsCte(projectId, search, params);
  const keyset = keysetClause(after, "visitor_id", params);
  const rowLimit = params.add(limit);

  const rows = await run<ActivityRow & { visitor_id: string }>(
    `
    WITH ${cte},
    ranked AS (
      SELECT *, ${sortColumns[sort]} AS sort_value FROM anonymous
    )
    SELECT * FROM ranked
    ${keyset}
    ORDER BY sort_value DESC, visitor_id ASC
    LIMIT ${rowLimit}
    `,
    params.values,
  );

  return rows.map((row) => ({ visitorId: row.visitor_id, ...toActivity(row) }));
};

export const countAnonymousVisitors = async (
  run: AnalyticsRunner,
  projectId: string,
  search: string | null,
): Promise<number> => {
  const params = createSqlParams();
  const project = params.add(projectId);
  const searchClause = search ? `AND strpos(lower(e.visitor_id), ${params.add(search)}) > 0` : "";
  const rows = await run<{ total: unknown }>(
    `
    SELECT count(DISTINCT e.visitor_id) AS total
    FROM events e
    LEFT JOIN person_visitor pv ON pv.project_id = e.project_id AND pv.visitor_id = e.visitor_id
    WHERE e.project_id = ${project} AND pv.visitor_id IS NULL ${searchClause}
    `,
    params.values,
  );

  return toNumber(rows[0]?.total);
};

export const projectHasEvents = async (run: AnalyticsRunner, projectId: string) => {
  const params = createSqlParams();
  const rows = await run<{ found: unknown }>(
    `SELECT count(*) AS found FROM (SELECT 1 FROM events WHERE project_id = ${params.add(projectId)} LIMIT 1)`,
    params.values,
  );

  return toNumber(rows[0]?.found) > 0;
};

const subjectVisitorsSql = (subject: ProfileSubject, project: string, params: SqlParams): string =>
  subject.kind === "visitor"
    ? `SELECT ${params.add(subject.visitorId)} AS visitor_id, NULL::TIMESTAMPTZ AS linked_at`
    : `SELECT visitor_id, linked_at FROM person_visitor WHERE project_id = ${project} AND distinct_id = ${params.add(subject.distinctId)}`;

const subjectScope = (projectId: string, subject: ProfileSubject) => {
  const params = createSqlParams();
  const project = params.add(projectId);
  const visitors = subjectVisitorsSql(subject, project, params);

  return {
    params,
    project,
    visitors,
    events: `SELECT * FROM events WHERE project_id = ${project} AND visitor_id IN (SELECT visitor_id FROM (${visitors}))`,
  };
};

export type ProfileSummary = {
  firstSeen: number | null;
  lastSeen: number | null;
  sessions: number;
  pageviews: number;
  customEvents: number;
  errors: number;
  totalEvents: number;
};

export const queryProfileSummary = async (
  run: AnalyticsRunner,
  projectId: string,
  subject: ProfileSubject,
): Promise<ProfileSummary> => {
  const scope = subjectScope(projectId, subject);
  const rows = await run<Record<string, unknown>>(
    `
    SELECT
      epoch_ms(min(occurred_at)) AS first_seen,
      epoch_ms(max(occurred_at)) AS last_seen,
      count(DISTINCT session_id) FILTER (WHERE type = 'pageview') AS sessions,
      count(*) FILTER (WHERE type = 'pageview') AS pageviews,
      count(*) FILTER (WHERE type = 'event') AS custom_events,
      count(*) FILTER (WHERE type = 'error') AS errors,
      count(*) AS total_events
    FROM (${scope.events})
    `,
    scope.params.values,
  );
  const row = rows[0] ?? {};

  return {
    firstSeen: optionalMs(row.first_seen),
    lastSeen: optionalMs(row.last_seen),
    sessions: toNumber(row.sessions),
    pageviews: toNumber(row.pageviews),
    customEvents: toNumber(row.custom_events),
    errors: toNumber(row.errors),
    totalEvents: toNumber(row.total_events),
  };
};

const latestPageviewValue = (column: string) =>
  `arg_max(e.${column}, e.occurred_at) FILTER (WHERE e.type = 'pageview')`;

const firstTaggedValue = (column: string) =>
  `arg_min(${column}, occurred_at) FILTER (WHERE type = 'pageview' AND ${column} IS NOT NULL)`;

export type ProfileVisitor = {
  visitorId: string;
  linkedAt: number | null;
  firstSeen: number | null;
  lastSeen: number | null;
  sessions: number;
  browser: string | null;
  browserVersion: string | null;
  os: string | null;
  deviceType: string | null;
  country: string | null;
  city: string | null;
};

export const queryProfileVisitors = async (
  run: AnalyticsRunner,
  projectId: string,
  subject: ProfileSubject,
  limit = PROFILE_VISITOR_LIMIT,
): Promise<ProfileVisitor[]> => {
  const scope = subjectScope(projectId, subject);
  const rowLimit = scope.params.add(limit);
  const rows = await run<Record<string, unknown>>(
    `
    SELECT
      v.visitor_id,
      epoch_ms(any_value(v.linked_at)) AS linked_at,
      epoch_ms(min(e.occurred_at)) AS first_seen,
      epoch_ms(max(e.occurred_at)) AS last_seen,
      count(DISTINCT e.session_id) FILTER (WHERE e.type = 'pageview') AS sessions,
      ${latestPageviewValue("browser")} AS browser,
      ${latestPageviewValue("browser_version")} AS browser_version,
      ${latestPageviewValue("os")} AS os,
      ${latestPageviewValue("device_type")} AS device_type,
      ${latestPageviewValue("country")} AS country,
      ${latestPageviewValue("city")} AS city
    FROM (${scope.visitors}) v
    LEFT JOIN events e ON e.project_id = ${scope.project} AND e.visitor_id = v.visitor_id
    GROUP BY v.visitor_id
    ORDER BY last_seen DESC NULLS LAST, v.visitor_id
    LIMIT ${rowLimit}
    `,
    scope.params.values,
  );

  return rows
    .filter((row) => subject.kind === "person" || row.last_seen !== null)
    .map((row) => ({
      visitorId: row.visitor_id as string,
      linkedAt: optionalMs(row.linked_at),
      firstSeen: optionalMs(row.first_seen),
      lastSeen: optionalMs(row.last_seen),
      sessions: toNumber(row.sessions),
      browser: (row.browser as string | null) ?? null,
      browserVersion: (row.browser_version as string | null) ?? null,
      os: (row.os as string | null) ?? null,
      deviceType: (row.device_type as string | null) ?? null,
      country: (row.country as string | null) ?? null,
      city: (row.city as string | null) ?? null,
    }));
};

export type RankedValue = { value: string; count: number };

export type ProfileTops = { pages: RankedValue[]; events: RankedValue[] };

export const queryProfileTops = async (
  run: AnalyticsRunner,
  projectId: string,
  subject: ProfileSubject,
  limit = PROFILE_TOP_LIMIT,
): Promise<ProfileTops> => {
  const scope = subjectScope(projectId, subject);
  const rowLimit = scope.params.add(limit);
  const rows = await run<{ kind: "page" | "event"; value: string; hits: unknown }>(
    `
    WITH subject_events AS (${scope.events}),
    ranked AS (
      SELECT kind, value, count(*) AS hits,
        row_number() OVER (PARTITION BY kind ORDER BY count(*) DESC, value) AS position
      FROM (
        SELECT 'page' AS kind, path AS value FROM subject_events WHERE type = 'pageview'
        UNION ALL
        SELECT 'event' AS kind, name AS value FROM subject_events WHERE type = 'event' AND name IS NOT NULL
      )
      GROUP BY kind, value
    )
    SELECT kind, value, hits FROM ranked WHERE position <= ${rowLimit} ORDER BY kind, position
    `,
    scope.params.values,
  );
  const tops: ProfileTops = { pages: [], events: [] };

  for (const row of rows) {
    (row.kind === "page" ? tops.pages : tops.events).push({
      value: row.value,
      count: toNumber(row.hits),
    });
  }

  return tops;
};

export type ProfileSession = {
  sessionId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  pageviews: number;
  customEvents: number;
  errors: number;
  entryPage: string | null;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

const sessionEventTypes = "('pageview', 'event', 'error', 'identify')";

export const queryProfileSessions = async (
  run: AnalyticsRunner,
  projectId: string,
  subject: ProfileSubject,
  after: SessionCursor | null,
  limit: number,
): Promise<ProfileSession[]> => {
  const scope = subjectScope(projectId, subject);
  const { params } = scope;
  const keyset = after
    ? `WHERE started_at < ${params.add(after.startedAt)} OR (started_at = ${params.add(after.startedAt)} AND session_id < ${params.add(after.sessionId)})`
    : "";
  const rowLimit = params.add(limit);
  const rows = await run<Record<string, unknown>>(
    `
    WITH subject_events AS (
      SELECT * FROM (${scope.events}) WHERE type IN ${sessionEventTypes}
    ),
    sessions AS (
      SELECT
        session_id,
        epoch_ms(min(occurred_at)) AS started_at,
        epoch_ms(max(occurred_at)) AS ended_at,
        count(*) FILTER (WHERE type = 'pageview') AS pageviews,
        count(*) FILTER (WHERE type = 'event') AS custom_events,
        count(*) FILTER (WHERE type = 'error') AS errors,
        arg_min(path, occurred_at) FILTER (WHERE type = 'pageview') AS entry_page,
        ${firstTaggedValue("referrer_domain")} AS referrer,
        ${firstTaggedValue("utm_source")} AS utm_source,
        ${firstTaggedValue("utm_medium")} AS utm_medium,
        ${firstTaggedValue("utm_campaign")} AS utm_campaign
      FROM subject_events
      GROUP BY session_id
      HAVING count(*) FILTER (WHERE type = 'pageview') > 0
    )
    SELECT * FROM sessions
    ${keyset}
    ORDER BY started_at DESC, session_id DESC
    LIMIT ${rowLimit}
    `,
    params.values,
  );

  return rows.map((row) => {
    const startedAt = toNumber(row.started_at);
    const endedAt = toNumber(row.ended_at);

    return {
      sessionId: row.session_id as string,
      startedAt,
      endedAt,
      durationMs: endedAt - startedAt,
      pageviews: toNumber(row.pageviews),
      customEvents: toNumber(row.custom_events),
      errors: toNumber(row.errors),
      entryPage: (row.entry_page as string | null) ?? null,
      referrer: (row.referrer as string | null) ?? null,
      utmSource: (row.utm_source as string | null) ?? null,
      utmMedium: (row.utm_medium as string | null) ?? null,
      utmCampaign: (row.utm_campaign as string | null) ?? null,
    };
  });
};

export type SessionEvent = {
  id: string;
  type: string;
  occurredAt: number;
  name: string | null;
  path: string;
  title: string;
  data: string | null;
  errorName: string | null;
  errorMessage: string | null;
};

export const querySessionEvents = async (
  run: AnalyticsRunner,
  projectId: string,
  subject: ProfileSubject,
  sessionId: string,
  limit = SESSION_EVENT_LIMIT,
): Promise<SessionEvent[]> => {
  const scope = subjectScope(projectId, subject);
  const session = scope.params.add(sessionId);
  const rowLimit = scope.params.add(limit);
  const rows = await run<Record<string, unknown>>(
    `
    SELECT id::VARCHAR AS id, type, epoch_ms(occurred_at) AS occurred_at, name, path, title,
      left(data::VARCHAR, 2000) AS data, error_name, error_message
    FROM (${scope.events})
    WHERE session_id = ${session} AND type IN ${sessionEventTypes}
    ORDER BY occurred_at, received_at, id
    LIMIT ${rowLimit}
    `,
    scope.params.values,
  );

  return rows.map((row) => ({
    id: row.id as string,
    type: row.type as string,
    occurredAt: toNumber(row.occurred_at),
    name: (row.name as string | null) ?? null,
    path: row.path as string,
    title: row.title as string,
    data: (row.data as string | null) ?? null,
    errorName: (row.error_name as string | null) ?? null,
    errorMessage: (row.error_message as string | null) ?? null,
  }));
};

export const queryVisitorLink = async (
  run: AnalyticsRunner,
  projectId: string,
  visitorId: string,
): Promise<string | null> => {
  const params = createSqlParams();
  const rows = await run<{ distinct_id: string }>(
    `SELECT distinct_id FROM person_visitor WHERE project_id = ${params.add(projectId)} AND visitor_id = ${params.add(visitorId)}`,
    params.values,
  );

  return rows[0]?.distinct_id ?? null;
};
