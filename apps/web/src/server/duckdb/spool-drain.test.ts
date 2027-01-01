import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SpooledEvent } from "../ingest/spooled-event";
import { applyDuckDbMigrations } from "./migrations";
import { duckDbOptions } from "./options";
import { createSpoolDrain } from "./spool-drain";

const spooledEvent = (overrides: Partial<SpooledEvent> = {}): SpooledEvent => ({
  id: crypto.randomUUID(),
  projectId: "project-1",
  type: "pageview",
  sessionId: "session-1",
  visitorId: "a1b2c3d4e5f60718",
  distinctId: null,
  name: null,
  url: "https://example.com/pricing?utm_source=newsletter",
  hostname: "example.com",
  path: "/pricing",
  query: "utm_source=newsletter",
  hash: null,
  referrerDomain: null,
  referrerPath: null,
  title: "Pricing",
  screen: "1440x900",
  language: "en-US",
  timezone: "Asia/Dhaka",
  browser: "Chrome",
  browserVersion: "124",
  os: "macOS",
  deviceType: "desktop",
  country: "BD",
  region: "13",
  city: "Dhaka",
  utmSource: "newsletter",
  utmMedium: null,
  utmCampaign: null,
  utmTerm: null,
  utmContent: null,
  clickIdType: null,
  clickId: null,
  data: { plan: "pro" },
  lcp: null,
  inp: null,
  cls: 0.05,
  fcp: null,
  ttfb: null,
  duration: 1200,
  errorName: null,
  errorMessage: null,
  errorStack: null,
  errorSource: null,
  errorLine: null,
  errorColumn: null,
  heatmapX: null,
  heatmapY: null,
  heatmapPageWidth: null,
  heatmapPageHeight: null,
  heatmapViewportWidth: null,
  heatmapViewportHeight: null,
  heatmapScrollPct: 75,
  heatmapSelector: null,
  userAgent: "Mozilla/5.0",
  occurredAt: Date.UTC(2026, 11, 31, 18, 30),
  receivedAt: Date.UTC(2026, 11, 31, 18, 30, 1),
  ...overrides,
});

describe("createSpoolDrain", () => {
  let sqlite: Database.Database;
  let instance: DuckDBInstance;
  let duckdb: DuckDBConnection;
  const silentLogger = { warn: () => undefined };

  const spool = (...payloads: (SpooledEvent | string)[]) => {
    const insert = sqlite.prepare("INSERT INTO event_spool (payload) VALUES (?)");
    for (const payload of payloads) {
      insert.run(typeof payload === "string" ? payload : JSON.stringify(payload));
    }
  };

  const spoolIds = () =>
    sqlite
      .prepare<[], { id: number }>("SELECT id FROM event_spool ORDER BY id")
      .all()
      .map((row) => row.id);

  const eventIds = async () =>
    (await duckdb.runAndReadAll("SELECT id::VARCHAR FROM events ORDER BY id")).getColumnsJS()[0];

  const cursor = async () =>
    Number(
      (await duckdb.runAndReadAll("SELECT last_spool_id FROM spool_cursor")).getRowsJS()[0]![0],
    );

  beforeEach(async () => {
    sqlite = new Database(":memory:");
    sqlite.exec(
      "CREATE TABLE event_spool (id INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)",
    );
    instance = await DuckDBInstance.create(":memory:", duckDbOptions);
    duckdb = await instance.connect();
    await applyDuckDbMigrations(duckdb);
  });

  afterEach(() => {
    duckdb.closeSync();
    instance.closeSync();
    sqlite.close();
  });

  it("moves spooled events into DuckDB with their columns and empties the spool", async () => {
    const event = spooledEvent();
    spool(event);

    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });

    expect(await drain()).toEqual({ read: 1, inserted: 1, skipped: 0 });
    expect(spoolIds()).toEqual([]);
    expect(await cursor()).toBe(1);

    const [row] = (
      await duckdb.runAndReadAll(
        `SELECT id::VARCHAR AS id, occurred_at, strftime(occurred_at AT TIME ZONE 'Asia/Dhaka', '%Y-%m-%d %H:%M') AS local_time,
          data->>'plan' AS plan, country, device_type, heatmap_scroll_pct, cls, duration FROM events`,
      )
    ).getRowObjectsJS();

    expect(row).toEqual({
      id: event.id,
      occurred_at: new Date(event.occurredAt),
      local_time: "2027-01-01 00:30",
      plan: "pro",
      country: "BD",
      device_type: "desktop",
      heatmap_scroll_pct: 75,
      cls: 0.05,
      duration: 1200,
    });
  });

  it("drains at most batchSize rows per run in spool id order", async () => {
    spool(...Array.from({ length: 5 }, () => spooledEvent()));
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 2, logger: silentLogger });

    expect((await drain()).read).toBe(2);
    expect(spoolIds()).toEqual([3, 4, 5]);
    expect((await drain()).read).toBe(2);
    expect((await drain()).read).toBe(1);
    expect((await drain()).read).toBe(0);
    expect(await eventIds()).toHaveLength(5);
  });

  it("does not duplicate events when the SQLite delete was lost after the DuckDB commit", async () => {
    const events = [spooledEvent(), spooledEvent()];
    spool(...events);
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    await drain();

    const restore = sqlite.prepare("INSERT INTO event_spool (id, payload) VALUES (?, ?)");
    events.forEach((event, index) => restore.run(index + 1, JSON.stringify(event)));
    spool(spooledEvent());

    expect(await drain()).toEqual({ read: 1, inserted: 1, skipped: 0 });
    expect(spoolIds()).toEqual([]);
    expect(await eventIds()).toHaveLength(3);
  });

  it("keeps new spool rows when SQLite was recreated behind the DuckDB cursor", async () => {
    spool(spooledEvent(), spooledEvent());
    await (
      await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger })
    )();

    sqlite.close();
    sqlite = new Database(":memory:");
    sqlite.exec(
      "CREATE TABLE event_spool (id INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)",
    );
    spool(spooledEvent());

    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    spool(spooledEvent());

    expect(spoolIds()).toEqual([3, 4]);
    expect(await drain()).toEqual({ read: 2, inserted: 2, skipped: 0 });
    expect(await eventIds()).toHaveLength(4);
  });

  it("skips malformed rows without blocking the rest of the queue", async () => {
    spool(
      "{not json",
      spooledEvent(),
      spooledEvent({ id: "not-a-uuid" }),
      JSON.stringify({ ...spooledEvent(), path: null }),
      spooledEvent({ heatmapScrollPct: 900 }),
      spooledEvent(),
    );
    const warnings: unknown[][] = [];
    const drain = await createSpoolDrain({
      sqlite,
      duckdb,
      batchSize: 100,
      logger: { warn: (...args: unknown[]) => warnings.push(args) },
    });

    expect(await drain()).toEqual({ read: 6, inserted: 2, skipped: 4 });
    expect(warnings).toHaveLength(4);
    expect(spoolIds()).toEqual([]);
    expect(await cursor()).toBe(6);
  });

  it("keeps the spool and cursor untouched when the DuckDB write fails", async () => {
    spool(spooledEvent(), spooledEvent());
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    await duckdb.run("ALTER TABLE events RENAME TO events_moved");

    await expect(drain()).rejects.toThrow();
    expect(spoolIds()).toEqual([1, 2]);
    expect(await cursor()).toBe(0);

    await duckdb.run("ALTER TABLE events_moved RENAME TO events");
    expect((await drain()).inserted).toBe(2);
  });
});

describe("applyDuckDbMigrations", () => {
  it("applies each migration once and rolls back a failing one", async () => {
    const instance = await DuckDBInstance.create(":memory:", duckDbOptions);
    const connection = await instance.connect();

    try {
      const migrations = [
        { name: "0001_create_a", sql: "CREATE TABLE a (id INTEGER)" },
        { name: "0002_broken", sql: "CREATE TABLE b (id INTEGER); SELECT * FROM missing_table" },
      ];

      await expect(applyDuckDbMigrations(connection, migrations)).rejects.toThrow("0002_broken");
      expect(await applyDuckDbMigrations(connection, migrations.slice(0, 1))).toEqual([]);

      const tables = (
        await connection.runAndReadAll("SELECT table_name FROM duckdb_tables() ORDER BY table_name")
      ).getColumnsJS()[0];
      expect(tables).toEqual(["a", "schema_migrations"]);
    } finally {
      connection.closeSync();
      instance.closeSync();
    }
  });
});
