import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyDuckDbMigrations } from "../duckdb/migrations";
import { duckDbOptions } from "../duckdb/options";
import { resolveRange } from "./range";
import type { AnalyticsRunner } from "./sql";
import {
  queryOnlineVisitors,
  queryWebBreakdowns,
  queryWebSummary,
  queryWebTimeseries,
} from "./web-queries";

type SeedEvent = {
  session: string;
  visitor: string;
  at: string;
  path?: string;
  type?: string;
  referrer?: string;
  country?: string;
  project?: string;
};

const events: SeedEvent[] = [
  {
    session: "s1",
    visitor: "v1",
    at: "2026-06-10T09:00:00Z",
    path: "/",
    referrer: "google.com",
    country: "DE",
  },
  { session: "s1", visitor: "v1", at: "2026-06-10T09:01:00Z", path: "/pricing", country: "DE" },
  {
    session: "s1",
    visitor: "v1",
    at: "2026-06-10T09:03:00Z",
    type: "event",
    path: "/pricing",
    country: "DE",
  },
  { session: "s2", visitor: "v2", at: "2026-06-10T22:30:00Z", path: "/blog", country: "US" },
  { session: "s3", visitor: "v1", at: "2026-06-11T08:00:00Z", path: "/", country: "DE" },
  { session: "s4", visitor: "v3", at: "2026-06-09T23:50:00Z", path: "/", country: "FR" },
  { session: "s4", visitor: "v3", at: "2026-06-10T00:10:00Z", path: "/docs", country: "FR" },
  { session: "s5", visitor: "v4", at: "2026-06-09T12:00:00Z", path: "/", country: "US" },
  { session: "s6", visitor: "v5", at: "2026-06-10T10:00:00Z", path: "/", project: "other" },
  { session: "s7", visitor: "v6", at: "2026-06-10T11:00:00Z", type: "performance", path: "/" },
];

let instance: DuckDBInstance;
let connection: DuckDBConnection;

const run: AnalyticsRunner = async (sql, params) => {
  const reader = await connection.runAndReadAll(sql, params);
  return reader.getRowObjectsJS() as never;
};

beforeAll(async () => {
  instance = await DuckDBInstance.create(":memory:", duckDbOptions);
  connection = await instance.connect();
  await applyDuckDbMigrations(connection);

  for (const event of events) {
    await connection.run(
      `INSERT INTO events (id, project_id, type, occurred_at, received_at, session_id, visitor_id,
        url, path, referrer_domain, title, screen, language, timezone, country, user_agent)
       VALUES (uuid(), $project, $type, $at::TIMESTAMPTZ, $at::TIMESTAMPTZ, $session, $visitor,
        'https://example.com' || $path, $path, $referrer, '', '', '', '', $country, '')`,
      {
        project: event.project ?? "p1",
        type: event.type ?? "pageview",
        at: event.at,
        session: event.session,
        visitor: event.visitor,
        path: event.path ?? "/",
        referrer: event.referrer ?? null,
        country: event.country ?? null,
      },
    );
  }
});

afterAll(() => {
  connection.closeSync();
  instance.closeSync();
});

const day = (from: string, to: string, timeZone = "UTC") =>
  resolveRange({ preset: "custom", from, to }, timeZone, Date.parse("2026-07-01T00:00:00Z"));

describe("queryWebSummary", () => {
  it("counts sessions by the day they started and keeps their later pageviews", async () => {
    const result = await queryWebSummary(run, {
      projectId: "p1",
      range: day("2026-06-10", "2026-06-10"),
      filters: {},
    });

    expect(result.hasEvents).toBe(true);
    expect(result.current).toEqual({
      visitors: 2,
      pageviews: 3,
      sessions: 2,
      bounces: 1,
      bounceRate: 0.5,
      avgSessionDurationMs: 90_000,
      viewsPerSession: 1.5,
    });
    expect(result.previous.sessions).toBe(2);
    expect(result.previous.pageviews).toBe(3);
    expect(result.previous.visitors).toBe(2);
  });

  it("applies session filters to every metric", async () => {
    const result = await queryWebSummary(run, {
      projectId: "p1",
      range: day("2026-06-10", "2026-06-11"),
      filters: { page: "/pricing" },
    });

    expect(result.current.sessions).toBe(1);
    expect(result.current.pageviews).toBe(2);

    const direct = await queryWebSummary(run, {
      projectId: "p1",
      range: day("2026-06-10", "2026-06-11"),
      filters: { referrer: "" },
    });

    expect(direct.current.sessions).toBe(2);
  });

  it("reports an empty project", async () => {
    const result = await queryWebSummary(run, {
      projectId: "missing",
      range: day("2026-06-10", "2026-06-10"),
      filters: {},
    });

    expect(result.hasEvents).toBe(false);
    expect(result.current.bounceRate).toBeNull();
  });
});

describe("queryWebTimeseries", () => {
  it("buckets by the viewer's local day", async () => {
    const utc = await queryWebTimeseries(run, {
      projectId: "p1",
      range: day("2026-06-09", "2026-06-11"),
      filters: {},
    });
    const tokyo = await queryWebTimeseries(run, {
      projectId: "p1",
      range: day("2026-06-09", "2026-06-11", "Asia/Tokyo"),
      filters: {},
    });

    expect(utc.map((point) => [point.bucket, point.sessions])).toEqual([
      ["2026-06-09", 2],
      ["2026-06-10", 2],
      ["2026-06-11", 1],
    ]);
    expect(tokyo.map((point) => [point.bucket, point.sessions])).toEqual([
      ["2026-06-09", 1],
      ["2026-06-10", 2],
      ["2026-06-11", 2],
    ]);
  });
});

describe("queryWebBreakdowns", () => {
  it("ranks values by visitors within the range", async () => {
    const result = await queryWebBreakdowns(run, {
      projectId: "p1",
      range: day("2026-06-10", "2026-06-11"),
      filters: {},
    });

    expect(result.totalVisitors).toBe(2);
    expect(result.dimensions.page[0]).toEqual({ value: "/", visitors: 1, count: 2 });
    expect(result.dimensions.referrer).toEqual([
      { value: null, visitors: 2, count: 2 },
      { value: "google.com", visitors: 1, count: 1 },
    ]);
    expect(result.dimensions.exit_page.map((row) => row.value)).toContain("/pricing");
  });
});

describe("queryOnlineVisitors", () => {
  it("counts distinct visitors in the last five minutes", async () => {
    expect(await queryOnlineVisitors(run, "p1", Date.parse("2026-06-10T09:04:00Z"))).toBe(1);
    expect(await queryOnlineVisitors(run, "p1", Date.parse("2026-06-10T09:10:00Z"))).toBe(0);
  });
});
