import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyDuckDbMigrations } from "../duckdb/migrations";
import { duckDbOptions } from "../duckdb/options";
import { type ActivityScope, queryActivityNewer, queryActivityPage } from "./activity-queries";
import { type ActivityEvent, decodeActivityCursor } from "./activity-query";
import type { AnalyticsRunner } from "./sql";

type SeedEvent = {
  id: string;
  at: string;
  type?: string;
  visitor?: string;
  session?: string;
  name?: string;
  path?: string;
  title?: string;
  errorMessage?: string;
  distinctId?: string;
  project?: string;
  data?: string;
};

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const SAME_INSTANT = "2026-06-10T12:00:00.000Z";

const events: SeedEvent[] = [
  { id: uuid(1), at: "2026-06-10T09:00:00Z", visitor: "v1", path: "/", title: "Home" },
  {
    id: uuid(2),
    at: "2026-06-10T09:01:00Z",
    visitor: "v1",
    type: "event",
    name: "signup_click",
    path: "/pricing",
    data: '{"plan":"pro"}',
  },
  {
    id: uuid(3),
    at: "2026-06-10T09:02:00Z",
    visitor: "v1",
    type: "identify",
    distinctId: "alice@example.com",
  },
  {
    id: uuid(4),
    at: "2026-06-10T09:03:00Z",
    visitor: "v2",
    type: "error",
    path: "/checkout",
    errorMessage: "Cannot read properties of undefined",
  },
  {
    id: uuid(5),
    at: "2026-06-10T09:04:00Z",
    visitor: "v2",
    type: "heatmap_click",
    path: "/checkout",
  },
  { id: uuid(6), at: "2026-06-10T09:05:00Z", visitor: "v3", type: "performance", path: "/blog" },
  ...[12, 10, 14, 11, 13].map((n) => ({
    id: uuid(n),
    at: SAME_INSTANT,
    visitor: "v3",
    path: "/same",
  })),
  { id: uuid(20), at: "2026-06-10T13:00:00Z", visitor: "v4", path: "/", project: "other" },
  {
    id: uuid(21),
    at: "2026-06-11T08:00:00Z",
    visitor: "v1",
    session: "s-late",
    path: "/docs",
    title: "Docs",
  },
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
        distinct_id, name, url, path, title, screen, language, timezone, data, error_message, user_agent)
       VALUES ($id::UUID, $project, $type, $at::TIMESTAMPTZ, $at::TIMESTAMPTZ, $session, $visitor,
        $distinct, $name, 'https://example.com' || $path, $path, $title, '', '', '', $data::JSON,
        $error, '')`,
      {
        id: event.id,
        project: event.project ?? "p1",
        type: event.type ?? "pageview",
        at: event.at,
        session: event.session ?? "s1",
        visitor: event.visitor ?? "v1",
        distinct: event.distinctId ?? null,
        name: event.name ?? null,
        path: event.path ?? "/",
        title: event.title ?? "",
        data: event.data ?? null,
        error: event.errorMessage ?? null,
      },
    );
  }

  await connection.run(
    `INSERT INTO person_visitor VALUES ('p1', 'v1', 'alice@example.com', NULL, '2026-06-10T09:02:00Z'),
      ('other', 'v4', 'alice@example.com', NULL, '2026-06-10T13:00:00Z')`,
  );
});

afterAll(() => {
  connection.closeSync();
  instance.closeSync();
});

const scope = (filters: ActivityScope["filters"] = {}, projectId = "p1"): ActivityScope => ({
  projectId,
  start: Date.parse("2026-06-01T00:00:00Z"),
  end: null,
  filters,
});

const ids = (list: ActivityEvent[]) => list.map((event) => event.id);

const collectAllPages = async (target: ActivityScope, limit: number) => {
  const collected: ActivityEvent[] = [];
  let before = null;
  let pages = 0;

  do {
    const page = await queryActivityPage(run, target, { before, limit });
    collected.push(...page.events);
    before = page.nextCursor ? decodeActivityCursor(page.nextCursor) : null;
    pages += 1;
  } while (before && pages < 50);

  return { collected, pages };
};

describe("queryActivityPage", () => {
  it("lists events newest first, excluding heatmaps and other projects", async () => {
    const page = await queryActivityPage(run, scope(), { before: null, limit: 50 });

    expect(ids(page.events)).toEqual([
      uuid(21),
      uuid(14),
      uuid(13),
      uuid(12),
      uuid(11),
      uuid(10),
      uuid(6),
      uuid(4),
      uuid(3),
      uuid(2),
      uuid(1),
    ]);
    expect(page.nextCursor).toBeNull();
    expect(page.projectHasEvents).toBe(true);
  });

  it("walks every event exactly once across pages that split identical timestamps", async () => {
    const all = await queryActivityPage(run, scope(), { before: null, limit: 50 });

    for (const limit of [1, 2, 3, 4]) {
      const { collected } = await collectAllPages(scope(), limit);
      expect(ids(collected)).toEqual(ids(all.events));
    }
  });

  it("returns only events newer than a cursor, oldest batch first, in display order", async () => {
    const all = await queryActivityPage(run, scope(), { before: null, limit: 50 });
    const middle = all.events.find((event) => event.id === uuid(12))!;

    const newer = await queryActivityNewer(run, scope(), {
      after: decodeActivityCursor(middle.cursor),
      limit: 2,
    });

    expect(ids(newer.events)).toEqual([uuid(14), uuid(13)]);
    expect(newer.hasMore).toBe(true);

    const rest = await queryActivityNewer(run, scope(), {
      after: decodeActivityCursor(newer.events[0]!.cursor),
      limit: 2,
    });

    expect(ids(rest.events)).toEqual([uuid(21)]);
    expect(rest.hasMore).toBe(false);
  });

  it("resolves the current person for events sent before identify", async () => {
    const page = await queryActivityPage(run, scope({ person: "alice@example.com" }), {
      before: null,
      limit: 50,
    });

    expect(ids(page.events)).toEqual([uuid(21), uuid(3), uuid(2), uuid(1)]);
    expect(page.events.every((event) => event.personDistinctId === "alice@example.com")).toBe(true);
    expect(page.events.find((event) => event.id === uuid(3))?.eventDistinctId).toBe(
      "alice@example.com",
    );

    const anonymous = await queryActivityPage(run, scope({ visitor: "v2" }), {
      before: null,
      limit: 50,
    });

    expect(ids(anonymous.events)).toEqual([uuid(4)]);
    expect(anonymous.events[0]?.personDistinctId).toBeNull();
  });

  it("applies type, name, path, session and search filters", async () => {
    const byTypes = await queryActivityPage(run, scope({ types: ["error", "heatmap_click"] }), {
      before: null,
      limit: 50,
    });
    expect(ids(byTypes.events)).toEqual([uuid(5), uuid(4)]);

    const byName = await queryActivityPage(run, scope({ name: "signup_click" }), {
      before: null,
      limit: 50,
    });
    expect(ids(byName.events)).toEqual([uuid(2)]);
    expect(byName.events[0]?.data).toEqual({ plan: "pro" });

    const byPath = await queryActivityPage(run, scope({ path: "/checkout" }), {
      before: null,
      limit: 50,
    });
    expect(ids(byPath.events)).toEqual([uuid(4)]);

    const bySession = await queryActivityPage(run, scope({ session: "s-late" }), {
      before: null,
      limit: 50,
    });
    expect(ids(bySession.events)).toEqual([uuid(21)]);

    const searches: [string, string[]][] = [
      ["SIGNUP", [uuid(2)]],
      ["docs", [uuid(21)]],
      ["home", [uuid(1)]],
      ["undefined", [uuid(4)]],
      ["100%", []],
    ];

    for (const [search, expected] of searches) {
      const result = await queryActivityPage(run, scope({ search }), { before: null, limit: 50 });
      expect(ids(result.events)).toEqual(expected);
    }
  });

  it("bounds by the range and reports whether the project has any events", async () => {
    const page = await queryActivityPage(
      run,
      {
        ...scope(),
        start: Date.parse("2026-06-10T09:04:00Z"),
        end: Date.parse("2026-06-10T12:00:00Z"),
      },
      { before: null, limit: 50 },
    );
    expect(ids(page.events)).toEqual([uuid(6)]);

    const empty = await queryActivityPage(run, scope({ name: "nope" }), {
      before: null,
      limit: 50,
    });
    expect(empty.events).toEqual([]);
    expect(empty.projectHasEvents).toBe(true);

    const missing = await queryActivityPage(run, scope({}, "missing"), { before: null, limit: 50 });
    expect(missing.projectHasEvents).toBe(false);
  });
});
